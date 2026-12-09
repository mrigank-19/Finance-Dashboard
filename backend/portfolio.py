"""Stage 5: the Investments page and the Net worth / Accounts page.

Investments come from the `holdings` table (filled by the stock / mutual fund imports);
the numbers are as of the last import, there is no live price feed.
Net worth history comes from `net_worth_history` (one row per day an import or a manual
account change happened).
"""
from datetime import date, datetime, timedelta

from sqlalchemy import text

from dashboard import get_accounts_and_net_worth, holding_value, holdings_rows, snapshot_net_worth
from recurring import to_date

CONCENTRATION_PCT = 35      # one holding above this share of the portfolio is worth a nudge
MANUAL_TYPES = ("bank", "cash", "fd")
NAME_MAX = 30
TXN_TYPES = ("bank", "cash")
TYPE_LABELS = {
    "bank": "Savings account",
    "cash": "Cash",
    "fd": "Fixed deposit",
    "broker": "Stocks",
    "mf_folio": "Mutual funds",
}


def _f(value):
    return float(value or 0)


def _day(value):
    """A date or datetime (or their text form) as a plain date."""
    return value.date() if isinstance(value, datetime) else to_date(value)


def _pct(part, whole):
    return round(part / whole * 100, 1) if whole else None


def _history_rows(conn):
    """All net worth snapshots, oldest first. `invested` is None until the Stage 5 migration is run."""
    try:
        rows = conn.execute(text("""
            SELECT snapshot_date, cash, investments, net_worth, invested
            FROM net_worth_history ORDER BY snapshot_date
        """)).mappings().all()
    except Exception:
        rows = conn.execute(text("""
            SELECT snapshot_date, cash, investments, net_worth
            FROM net_worth_history ORDER BY snapshot_date
        """)).mappings().all()
    return [{
        "date": to_date(r["snapshot_date"]).isoformat(),
        "cash": _f(r["cash"]),
        "investments": _f(r["investments"]),
        "net_worth": _f(r["net_worth"]),
        "invested": _f(r["invested"]) if "invested" in r and r["invested"] is not None else None,
    } for r in rows]


# -------------------------------------------------------------- investments

def get_investments(conn):
    holdings = []
    for r in holdings_rows(conn):
        qty, avg = _f(r["quantity"]), _f(r["avg_buy_price"])
        price_known = r["current_price"] is not None
        cur = _f(r["current_price"]) if price_known else avg
        value, invested = holding_value(r)
        holdings.append({
            "holding_id": r["holding_id"],
            "name": r["instrument_name"],
            "type": r["instrument_type"],
            "platform": r["platform"],
            "quantity": qty,
            "avg_price": round(avg, 2),
            "current_price": round(cur, 2),
            "price_known": price_known,
            "invested": round(invested, 2),
            "value": round(value, 2),
            "pnl": round(value - invested, 2),
            "pnl_pct": _pct(value - invested, invested),
        })

    total_value = sum(h["value"] for h in holdings)
    total_invested = sum(h["invested"] for h in holdings)
    for h in holdings:
        h["weight"] = _pct(h["value"], total_value) or 0.0
    holdings.sort(key=lambda h: -h["value"])

    by_type = []
    for key, label in (("stocks", "Stocks"), ("mf", "Mutual funds")):
        part = [h for h in holdings if h["type"] == key]
        if not part:
            continue
        value = sum(h["value"] for h in part)
        invested = sum(h["invested"] for h in part)
        by_type.append({
            "type": key, "label": label, "count": len(part),
            "value": round(value, 2), "invested": round(invested, 2),
            "pnl": round(value - invested, 2), "pnl_pct": _pct(value - invested, invested),
            "pct": _pct(value, total_value) or 0.0,
        })

    summary = None
    if holdings:
        summary = {
            "value": round(total_value, 2),
            "invested": round(total_invested, 2),
            "pnl": round(total_value - total_invested, 2),
            "pnl_pct": _pct(total_value - total_invested, total_invested),
            "count": len(holdings),
        }

    insights = []
    if summary:
        pnl = summary["pnl"]
        if summary["pnl_pct"] is not None:
            insights.append({
                "tone": "good" if pnl >= 0 else "bad",
                "text": f"Your portfolio is {'up' if pnl >= 0 else 'down'} {abs(summary['pnl_pct']):.1f}% "
                        f"on what you put in.",
            })
        unpriced = sum(1 for h in holdings if not h["price_known"])
        if unpriced:   # a data-quality warning outranks the nice-to-know items below
            insights.append({"tone": "info",
                             "text": f"{unpriced} holding{'s have' if unpriced != 1 else ' has'} no current price, "
                                     "so it is valued at what you paid."})
        if len(holdings) >= 2:
            top = holdings[0]
            if top["weight"] >= CONCENTRATION_PCT:
                insights.append({
                    "tone": "info",
                    "text": f"{top['name']} is {top['weight']:.0f}% of your portfolio. "
                            "One holding carrying that much makes the whole portfolio swing with it.",
                })
            ranked = sorted((h for h in holdings if h["pnl_pct"] is not None), key=lambda h: h["pnl_pct"])
            if len(ranked) >= 2:
                best, worst = ranked[-1], ranked[0]
                if best["pnl_pct"] > 0:
                    insights.append({"tone": "good",
                                     "text": f"Best performer: {best['name']} ({best['pnl_pct']:+.1f}%)."})
                if worst["pnl_pct"] < 0:
                    insights.append({"tone": "bad",
                                     "text": f"Weakest: {worst['name']} ({worst['pnl_pct']:+.1f}%)."})

    history = [{"date": p["date"], "value": p["investments"], "invested": p["invested"]}
               for p in _history_rows(conn) if p["investments"] > 0]

    last = conn.execute(text(
        "SELECT MAX(imported_at) FROM import_log WHERE import_type IN ('stock', 'mf')")).scalar()
    prices_as_of = _day(last).isoformat() if last else None

    return {
        "summary": summary,
        "by_type": by_type,
        "holdings": holdings,
        "insights": insights[:4],
        "history": history,
        "prices_as_of": prices_as_of,
        "prices_age_days": (date.today() - _day(prices_as_of)).days if prices_as_of else None,
    }


# ----------------------------------------------------------------- net worth

def _account_extras(conn):
    """account_id -> (source, interest_rate, maturity_date). Falls back if the migration has not run."""
    try:
        rows = conn.execute(text(
            "SELECT account_id, source, interest_rate, maturity_date FROM accounts")).mappings().all()
    except Exception:
        rows = conn.execute(text("SELECT account_id, source FROM accounts")).mappings().all()
    out = {}
    for r in rows:
        rate = r["interest_rate"] if "interest_rate" in r else None
        mat = r["maturity_date"] if "maturity_date" in r else None
        out[r["account_id"]] = (r["source"], None if rate is None else _f(rate),
                                to_date(mat) if mat else None)
    return out


def _change_over(history, days=30):
    """Net worth change from the oldest snapshot inside the last `days` (or the first ever) to the latest."""
    if len(history) < 2:
        return None
    latest = history[-1]
    cutoff = to_date(latest["date"]) - timedelta(days=days)
    window = [p for p in history if to_date(p["date"]) >= cutoff]
    start = window[0] if window and window[0] is not latest else history[0]
    if start is latest:
        return None
    amount = latest["net_worth"] - start["net_worth"]
    return {"since": start["date"], "amount": round(amount, 2),
            "pct": _pct(amount, abs(start["net_worth"]))}


def _txn_counts(conn):
    rows = conn.execute(text("SELECT account_id, COUNT(*) AS n FROM transactions GROUP BY account_id")).mappings().all()
    return {r["account_id"]: int(r["n"]) for r in rows}


def _platform_rows(conn):
    """Investments grouped by the platform they are kept on, shaped like account rows for the page."""
    by_platform = {}
    for h in holdings_rows(conn):
        value, cost = holding_value(h)
        p = by_platform.setdefault(h["platform"], {"value": 0.0, "cost": 0.0, "count": 0, "types": set()})
        p["value"] += value
        p["cost"] += cost
        p["count"] += 1
        p["types"].add(h["instrument_type"])
    rows = []
    for name, p in sorted(by_platform.items(), key=lambda kv: -kv[1]["value"]):
        label = "Stocks and funds" if len(p["types"]) > 1 else ("Mutual funds" if "mf" in p["types"] else "Stocks")
        rows.append({
            "account_id": None, "account_name": name, "account_type": "investments", "kind": "investment",
            "balance": round(p["value"], 2), "balance_known": True, "type_label": label,
            "origin": f"{p['count']} holding{'s' if p['count'] != 1 else ''}", "source": None, "editable": False,
            "has_transactions": False, "interest_rate": None, "maturity_date": None, "days_to_maturity": None,
        })
    return rows


def get_net_worth_page(conn):
    accounts, net_worth = get_accounts_and_net_worth(conn)
    extras = _account_extras(conn)
    txn_counts = _txn_counts(conn)
    today = date.today()

    out = []
    for a in accounts:
        source, rate, maturity = extras.get(a["account_id"], (None, None, None))
        is_bank = a["account_type"] == "bank"
        out.append({
            **a,
            "type_label": TYPE_LABELS.get(a["account_type"], "Account"),
            "source": source,
            "origin": "Added by you" if source == "manual" else "Bank statement" if is_bank else "Imported",
            "editable": source == "manual" or is_bank,
            "has_transactions": txn_counts.get(a["account_id"], 0) > 0,
            "interest_rate": rate,
            "maturity_date": maturity.isoformat() if maturity else None,
            "days_to_maturity": (maturity - today).days if maturity else None,
        })
    investments = _platform_rows(conn)

    # stacked-bar breakdown: accounts by type, investments split into stocks and mutual funds
    totals = {}
    for a in out:
        totals[a["account_type"]] = totals.get(a["account_type"], 0.0) + a["balance"]
    for h in holdings_rows(conn):
        key = "mf_folio" if h["instrument_type"] == "mf" else "broker"
        totals[key] = totals.get(key, 0.0) + holding_value(h)[0]
    total = sum(v for v in totals.values() if v > 0)
    breakdown = [
        {"type": t, "label": TYPE_LABELS.get(t, "Other"), "value": round(v, 2), "pct": _pct(v, total) or 0.0}
        for t, v in sorted(totals.items(), key=lambda kv: -kv[1]) if v > 0
    ]

    groups = []
    for title, types in (("Bank and cash", ("bank", "cash")), ("Deposits", ("fd",))):
        members = [a for a in out if a["account_type"] in types]
        if members:
            groups.append({"title": title, "total": round(sum(m["balance"] for m in members), 2),
                           "accounts": members})
    if investments:
        groups.append({"title": "Investments", "total": round(sum(m["balance"] for m in investments), 2),
                       "accounts": investments})
    others = [a for a in out if a["account_type"] not in ("bank", "cash", "fd")]
    if others:
        groups.append({"title": "Other", "total": round(sum(m["balance"] for m in others), 2),
                       "accounts": others})

    # loans you still owe on (Stage 6); empty until migration_stage6.sql has been run
    owed = []
    try:
        from loans import get_loans
        owed = [{"loan_id": l["loan_id"], "name": l["name"], "lender": l["lender"],
                 "outstanding": l["outstanding"], "emi": l["emi"], "annual_rate": l["annual_rate"],
                 "end_date": l["end_date"]}
                for l in get_loans(conn)["loans"] if not l["closed"]]
    except Exception as exc:
        print("loans skipped:", exc)

    history = _history_rows(conn)
    return {
        "net_worth": net_worth,
        "breakdown": breakdown,
        "groups": groups,
        "loans": owed,
        "history": [{"date": p["date"], "value": p["net_worth"]} for p in history],
        "change_30d": _change_over(history, 30),
    }


# ----------------------------------------------------------------- accounts
# Accounts are bank accounts, cash and fixed deposits. Bank accounts get their transactions and
# balance from statement imports; cash and FDs are kept up to date by hand.

def _check_account_fields(account_name, balance, interest_rate, maturity_date, balance_required):
    """Returns (error, maturity as date or None)."""
    name = (account_name or "").strip()
    if not name:
        return "Give the account a name.", None
    if len(name) > NAME_MAX:
        return f"The name can be at most {NAME_MAX} characters.", None
    if balance is None and balance_required:
        return "Enter the balance.", None
    if balance is not None and balance < 0:
        return "The balance can't be negative.", None
    if interest_rate is not None and not 0 <= interest_rate <= 100:
        return "Interest rate should be between 0 and 100.", None
    maturity = None
    if maturity_date:
        try:
            maturity = date.fromisoformat(maturity_date)
        except ValueError:
            return "Maturity date should look like 2027-03-31.", None
    return None, maturity


def _name_taken(conn, name, exclude_id=None):
    n = conn.execute(text("""
        SELECT COUNT(*) FROM accounts
        WHERE LOWER(account_name) = LOWER(:name) AND account_id <> :id
          AND (account_type IS NULL OR account_type NOT IN ('broker', 'mf_folio'))
    """), {"name": name.strip(), "id": exclude_id if exclude_id is not None else -1}).scalar()
    return bool(n)


def list_accounts(conn):
    """For the account dropdowns. Old broker / mutual fund 'accounts' are never listed."""
    rows = conn.execute(text("""
        SELECT account_id, account_name, account_type, source FROM accounts
        WHERE account_type IS NULL OR account_type NOT IN ('broker', 'mf_folio')
        ORDER BY account_id
    """)).mappings().all()
    return [dict(r) for r in rows]


def check_txn_account(conn, account_id):
    """Transactions and statements can only go into a bank account or cash. Returns an error text or None."""
    row = conn.execute(text("SELECT account_type FROM accounts WHERE account_id = :id"), {"id": account_id}).mappings().first()
    if row is None:
        return "That account doesn't exist. Add it on the Net worth page first."
    if row["account_type"] not in TXN_TYPES:
        return "Transactions can only go into a bank account or cash."
    return None


def create_manual_account(conn, account_name, account_type, balance, interest_rate, maturity_date):
    if account_type not in MANUAL_TYPES:
        return "Choose Bank account, Cash or Fixed deposit."
    is_bank, is_fd = account_type == "bank", account_type == "fd"
    error, maturity = _check_account_fields(account_name, balance, interest_rate, maturity_date, balance_required=not is_bank)
    if error:
        return error
    if _name_taken(conn, account_name):
        return "You already have an account with that name."
    conn.execute(text("""
        INSERT INTO accounts (account_name, account_type, source, current_balance, interest_rate, maturity_date)
        VALUES (:name, :type, :source, :balance, :rate, :maturity)
    """), {"name": account_name.strip(), "type": account_type, "source": "csv_import" if is_bank else "manual",
           "balance": None if balance is None else round(balance, 2),
           "rate": interest_rate if (is_fd or is_bank) else None,
           "maturity": maturity.isoformat() if (is_fd and maturity) else None})
    conn.commit()
    snapshot_net_worth(conn)
    return None


def _account_row(conn, account_id):
    return conn.execute(text("SELECT account_id, account_type, source FROM accounts WHERE account_id = :id"),
                        {"id": account_id}).mappings().first()


def _is_editable(row):
    return row is not None and row["account_type"] in MANUAL_TYPES and (row["source"] == "manual" or row["account_type"] == "bank")


def update_manual_account(conn, account_id, account_name, balance, interest_rate, maturity_date):
    row = _account_row(conn, account_id)
    if row is None:
        return "Account not found."
    if not _is_editable(row):
        return "Imported accounts update when you import a new file."
    is_bank, is_fd = row["account_type"] == "bank", row["account_type"] == "fd"
    error, maturity = _check_account_fields(account_name, balance, interest_rate, maturity_date, balance_required=not is_bank)
    if error:
        return error
    if _name_taken(conn, account_name, account_id):
        return "You already have an account with that name."
    has_txns = conn.execute(text("SELECT COUNT(*) FROM transactions WHERE account_id = :id"), {"id": account_id}).scalar() > 0
    # a bank account's balance comes from its statements; it can only be typed in before any exist
    keep_balance = is_bank and (has_txns or balance is None)
    conn.execute(text(f"""
        UPDATE accounts SET account_name = :name,
               {"" if keep_balance else "current_balance = :balance,"}
               interest_rate = :rate, maturity_date = :maturity
        WHERE account_id = :id
    """), {"id": account_id, "name": account_name.strip(),
           **({} if keep_balance else {"balance": round(balance, 2)}),
           "rate": interest_rate if (is_fd or is_bank) else None,
           "maturity": maturity.isoformat() if (is_fd and maturity) else None})
    conn.commit()
    snapshot_net_worth(conn)
    return None


def delete_manual_account(conn, account_id):
    row = _account_row(conn, account_id)
    if row is None:
        return "Account not found."
    if not _is_editable(row):
        return "Only accounts you added can be removed here."
    used = conn.execute(text("SELECT COUNT(*) FROM transactions WHERE account_id = :id"), {"id": account_id}).scalar()
    used += conn.execute(text("SELECT COUNT(*) FROM import_log WHERE account_id = :id"), {"id": account_id}).scalar()
    if used:
        return "This account has transactions or imports attached, so it can't be removed."
    try:
        linked = conn.execute(text("SELECT COUNT(*) FROM goals WHERE account_id = :id"), {"id": account_id}).scalar()
    except Exception:
        linked = 0
    if linked:
        return "A savings goal follows this account. Change or delete the goal first."
    conn.execute(text("DELETE FROM accounts WHERE account_id = :id"), {"id": account_id})
    conn.commit()
    snapshot_net_worth(conn)
    return None
