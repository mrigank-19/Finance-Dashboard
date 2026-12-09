"""Stage 5: the Investments page and the Net worth / Accounts page.

Investments come from the `holdings` table (filled by the stock / mutual fund imports);
the numbers are as of the last import, there is no live price feed.
Net worth history comes from `net_worth_history` (one row per day an import or a manual
account change happened).
"""
from datetime import date, datetime, timedelta

from sqlalchemy import text

from dashboard import INVEST_TYPES, get_accounts_and_net_worth, snapshot_net_worth
from recurring import to_date

CONCENTRATION_PCT = 35      # one holding above this share of the portfolio is worth a nudge
MANUAL_TYPES = ("cash", "fd")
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
    rows = conn.execute(text("""
        SELECT h.holding_id, h.instrument_name, h.instrument_type, h.quantity,
               h.avg_buy_price, h.current_price, h.isin, h.folio_number,
               a.account_id, a.account_name
        FROM holdings h
        JOIN accounts a ON a.account_id = h.account_id
        WHERE a.account_type IS NULL OR a.account_type <> 'aa_sandbox'
    """)).mappings().all()

    holdings = []
    for r in rows:
        qty, avg = _f(r["quantity"]), _f(r["avg_buy_price"])
        price_known = r["current_price"] is not None
        cur = _f(r["current_price"]) if price_known else avg
        invested, value = qty * avg, qty * cur
        holdings.append({
            "holding_id": r["holding_id"],
            "name": r["instrument_name"],
            "type": r["instrument_type"],
            "account": r["account_name"],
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


def get_net_worth_page(conn):
    accounts, net_worth = get_accounts_and_net_worth(conn)
    extras = _account_extras(conn)
    today = date.today()

    out = []
    for a in accounts:
        source, rate, maturity = extras.get(a["account_id"], (None, None, None))
        out.append({
            **a,
            "type_label": TYPE_LABELS.get(a["account_type"], "Account"),
            "source": source,
            "editable": source == "manual",
            "interest_rate": rate,
            "maturity_date": maturity.isoformat() if maturity else None,
            "days_to_maturity": (maturity - today).days if maturity else None,
        })

    # stacked-bar breakdown by account type
    totals = {}
    for a in out:
        totals[a["account_type"]] = totals.get(a["account_type"], 0.0) + a["balance"]
    total = sum(v for v in totals.values() if v > 0)
    breakdown = [
        {"type": t, "label": TYPE_LABELS.get(t, "Other"), "value": round(v, 2), "pct": _pct(v, total) or 0.0}
        for t, v in sorted(totals.items(), key=lambda kv: -kv[1]) if v > 0
    ]

    groups = []
    for title, types in (("Bank and cash", ("bank", "cash")), ("Deposits", ("fd",)),
                         ("Investments", tuple(INVEST_TYPES))):
        members = [a for a in out if a["account_type"] in types]
        if members:
            groups.append({"title": title, "total": round(sum(m["balance"] for m in members), 2),
                           "accounts": members})
    others = [a for a in out if a["account_type"] not in ("bank", "cash", "fd", *INVEST_TYPES)]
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


# ----------------------------------------------------------- manual accounts

def _check_manual_fields(account_name, balance, interest_rate, maturity_date):
    """Returns (error, maturity as date or None)."""
    name = (account_name or "").strip()
    if not name:
        return "Give the account a name.", None
    if len(name) > 30:
        return "The name can be at most 30 characters.", None
    if balance is None or balance < 0:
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


def create_manual_account(conn, account_name, account_type, balance, interest_rate, maturity_date):
    if account_type not in MANUAL_TYPES:
        return "Choose Cash or Fixed deposit."
    error, maturity = _check_manual_fields(account_name, balance, interest_rate, maturity_date)
    if error:
        return error
    is_fd = account_type == "fd"
    conn.execute(text("""
        INSERT INTO accounts (account_name, account_type, source, current_balance, interest_rate, maturity_date)
        VALUES (:name, :type, 'manual', :balance, :rate, :maturity)
    """), {"name": account_name.strip(), "type": account_type, "balance": round(balance, 2),
           "rate": interest_rate if is_fd else None,
           "maturity": maturity.isoformat() if (is_fd and maturity) else None})
    conn.commit()
    snapshot_net_worth(conn)
    return None


def _manual_row(conn, account_id):
    return conn.execute(text("SELECT account_id, account_type, source FROM accounts WHERE account_id = :id"),
                        {"id": account_id}).mappings().first()


def update_manual_account(conn, account_id, account_name, balance, interest_rate, maturity_date):
    row = _manual_row(conn, account_id)
    if row is None:
        return "Account not found."
    if row["source"] != "manual":
        return "Imported accounts update when you import a new file."
    error, maturity = _check_manual_fields(account_name, balance, interest_rate, maturity_date)
    if error:
        return error
    is_fd = row["account_type"] == "fd"
    conn.execute(text("""
        UPDATE accounts SET account_name = :name, current_balance = :balance,
               interest_rate = :rate, maturity_date = :maturity
        WHERE account_id = :id
    """), {"id": account_id, "name": account_name.strip(), "balance": round(balance, 2),
           "rate": interest_rate if is_fd else None,
           "maturity": maturity.isoformat() if (is_fd and maturity) else None})
    conn.commit()
    snapshot_net_worth(conn)
    return None


def delete_manual_account(conn, account_id):
    row = _manual_row(conn, account_id)
    if row is None:
        return "Account not found."
    if row["source"] != "manual":
        return "Only accounts you added by hand can be removed here."
    used = conn.execute(text("SELECT COUNT(*) FROM transactions WHERE account_id = :id"), {"id": account_id}).scalar()
    used += conn.execute(text("SELECT COUNT(*) FROM holdings WHERE account_id = :id"), {"id": account_id}).scalar()
    if used:
        return "This account has transactions or holdings attached, so it can't be removed."
    conn.execute(text("DELETE FROM accounts WHERE account_id = :id"), {"id": account_id})
    conn.commit()
    snapshot_net_worth(conn)
    return None
