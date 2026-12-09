import calendar
from datetime import date, timedelta

from sqlalchemy import text

from recurring import add_months, detect_recurring, get_freshness, load_rows, to_date

CASH_TYPES = ("bank", "cash")
INVEST_TYPES = ("broker", "mf_folio")

# Money moving between your own accounts / into investments is not spending or income.
# Anything categorised "Transfer" is left out of spend, income, charts and recurring.
TRANSFER_CATEGORY = "Transfer"
MIN_COMPARE_DAYS = 7       # a month-so-far shorter than this is too small to compare

MIN_INSIGHT_AMOUNT = 500   # ignore tiny categories when looking for spikes
SPIKE_PERCENT = 40         # "up by 40% or more" counts as a spike


def inr(n):
    """12345678 -> '1,23,45,678' (Indian digit grouping)."""
    n = int(round(n))
    sign = "-" if n < 0 else ""
    s = str(abs(n))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        s = ",".join(parts + [tail])
    return f"{sign}₹{s}"


def _f(value):
    return float(value or 0)


# ---------------------------------------------------------------- net worth

def holdings_rows(conn):
    """Every holding with the platform it is kept on (Groww, Zerodha...). Holdings are not tied to an account.
    Before migration_accounts.sql has been run the platform is read from the old broker account's name."""
    cols = "h.holding_id, h.instrument_name, h.instrument_type, h.quantity, h.avg_buy_price, h.current_price, h.isin, h.folio_number"
    try:
        rows = conn.execute(text(f"SELECT {cols}, h.platform AS platform FROM holdings h")).mappings().all()
    except Exception:
        rows = conn.execute(text(
            f"SELECT {cols}, a.account_name AS platform FROM holdings h LEFT JOIN accounts a ON a.account_id = h.account_id"
        )).mappings().all()
    return [dict(r, platform=r["platform"] or "Other") for r in rows]


def holding_value(row):
    """(value, cost) of one holding. A holding with no price is valued at what you paid."""
    qty, avg = _f(row["quantity"]), _f(row["avg_buy_price"])
    price = _f(row["current_price"]) if row["current_price"] is not None else avg
    return qty * price, qty * avg


def get_accounts_and_net_worth(conn):
    """Accounts are places your money moves through: bank accounts, cash and fixed deposits.
    Investments are separate: they come from the holdings table and are not accounts."""
    result = conn.execute(text("""
        SELECT account_id, account_name, account_type, current_balance
        FROM accounts
        WHERE account_type IS NULL OR account_type NOT IN ('aa_sandbox', 'broker', 'mf_folio')
        ORDER BY account_id
    """))

    accounts = []
    cash = 0.0
    for row in result.mappings():
        balance = _f(row["current_balance"])
        cash += balance
        accounts.append({
            "account_id": row["account_id"],
            "account_name": row["account_name"],
            "account_type": row["account_type"],
            "kind": "cash",
            "balance": round(balance, 2),
            "balance_known": row["current_balance"] is not None,
        })

    investments = invested = 0.0
    for h in holdings_rows(conn):
        value, cost = holding_value(h)
        investments += value
        invested += cost

    # what you still owe on loans (Stage 6); 0 until migration_stage6.sql has been run
    try:
        from loans import total_outstanding
        loan_debt = total_outstanding(conn)
    except Exception as exc:
        print("loans skipped:", exc)
        loan_debt = 0.0

    # what you owe on credit cards (Stage 8); 0 until migration_stage8.sql has been run
    try:
        from cards import total_card_debt
        card_debt = total_card_debt(conn)
    except Exception as exc:
        print("cards skipped:", exc)
        card_debt = 0.0
    liabilities = loan_debt + card_debt

    net_worth = {
        "total": round(cash + investments - liabilities, 2),
        "liabilities": round(liabilities, 2),
        "loan_debt": round(loan_debt, 2),
        "card_debt": round(card_debt, 2),
        "cash": round(cash, 2),
        "investments": round(investments, 2),
        "invested": round(invested, 2),
        "gain": round(investments - invested, 2),
        "gain_pct": round((investments - invested) / invested * 100, 1) if invested else None,
    }
    return accounts, net_worth


def snapshot_net_worth(conn):
    """Store today's net worth (one row per day). Called after each import."""
    _, nw = get_accounts_and_net_worth(conn)
    today = date.today().isoformat()
    params = {"d": today, "cash": nw["cash"], "inv": nw["investments"], "total": nw["total"]}

    exists = conn.execute(
        text("SELECT COUNT(*) FROM net_worth_history WHERE snapshot_date = :d"), {"d": today}
    ).scalar()
    if exists:
        conn.execute(text("""
            UPDATE net_worth_history SET cash = :cash, investments = :inv, net_worth = :total
            WHERE snapshot_date = :d
        """), params)
    else:
        conn.execute(text("""
            INSERT INTO net_worth_history (snapshot_date, cash, investments, net_worth)
            VALUES (:d, :cash, :inv, :total)
        """), params)
    conn.commit()

    # this month's health score for the trend (skipped quietly until migration_stage7.sql is run)
    try:
        from health import record_health
        record_health(conn)
    except Exception as exc:
        print("health snapshot skipped:", exc)

    # amount invested (for the Investments chart); skipped quietly until migration_stage5.sql is run
    try:
        conn.execute(text("UPDATE net_worth_history SET invested = :invested WHERE snapshot_date = :d"),
                     {"d": today, "invested": nw["invested"]})
        conn.commit()
    except Exception as exc:
        print("invested snapshot skipped:", exc)


def get_net_worth_history(conn, limit=90):
    rows = conn.execute(text("""
        SELECT snapshot_date, net_worth FROM net_worth_history
        ORDER BY snapshot_date DESC LIMIT :limit
    """), {"limit": limit}).mappings().all()
    return [{"date": to_date(r["snapshot_date"]).isoformat(), "value": _f(r["net_worth"])}
            for r in reversed(rows)]


# ------------------------------------------------------------------ spending

def _total(conn, txn_type, start, end):
    return _f(conn.execute(text("""
        SELECT SUM(t.amount) FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.category_id
        WHERE t.is_split = FALSE AND t.txn_type = :txn_type
          AND (c.category_name IS NULL OR c.category_name <> :transfer)
          AND t.transaction_date >= :start AND t.transaction_date < :end
    """), {"txn_type": txn_type, "transfer": TRANSFER_CATEGORY,
           "start": start.isoformat(), "end": end.isoformat()}).scalar())


def _by_category(conn, start, end):
    result = conn.execute(text("""
        SELECT c.category_name AS name, SUM(t.amount) AS total
        FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.category_id
        WHERE t.is_split = FALSE AND t.txn_type = 'debit'
          AND (c.category_name IS NULL OR c.category_name <> :transfer)
          AND t.transaction_date >= :start AND t.transaction_date < :end
        GROUP BY c.category_name
    """), {"transfer": TRANSFER_CATEGORY, "start": start.isoformat(), "end": end.isoformat()})
    return {(r["name"] or "Uncategorised"): _f(r["total"]) for r in result.mappings()}


def _daily_cumulative(conn, start, end, through_day, days_in_month):
    """Running total of debits per day of the month. Days after `through_day`
    are None so the chart line stops where the data stops."""
    result = conn.execute(text("""
        SELECT t.transaction_date AS d, SUM(t.amount) AS total FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.category_id
        WHERE t.is_split = FALSE AND t.txn_type = 'debit'
          AND (c.category_name IS NULL OR c.category_name <> :transfer)
          AND t.transaction_date >= :start AND t.transaction_date < :end
        GROUP BY t.transaction_date
    """), {"transfer": TRANSFER_CATEGORY, "start": start.isoformat(), "end": end.isoformat()})
    per_day = {to_date(r["d"]).day: _f(r["total"]) for r in result.mappings()}

    series, running = [], 0.0
    for day in range(1, days_in_month + 1):
        if day > through_day:
            series.append(None)
            continue
        running += per_day.get(day, 0.0)
        series.append(round(running, 2))
    return series


def _recent(conn, limit=8):
    result = conn.execute(text("""
        SELECT t.transaction_id, t.transaction_date, t.description, t.merchant,
               t.amount, t.txn_type, t.is_recurring, a.account_name, c.category_name
        FROM transactions t
        LEFT JOIN accounts a ON t.account_id = a.account_id
        LEFT JOIN categories c ON t.category_id = c.category_id
        WHERE t.is_split = FALSE
        ORDER BY t.transaction_date DESC, t.transaction_id DESC
        LIMIT :limit
    """), {"limit": limit})
    rows = []
    for r in result.mappings():
        row = dict(r)
        row["transaction_date"] = to_date(row["transaction_date"]).isoformat()
        row["amount"] = _f(row["amount"])
        row["is_recurring"] = bool(row["is_recurring"])
        rows.append(row)
    return rows


def _top_categories(by_category, spent, keep=5):
    ordered = sorted(by_category.items(), key=lambda kv: kv[1], reverse=True)
    top = ordered[:keep]
    rest = sum(v for _, v in ordered[keep:])
    if rest > 0:
        top.append(("Others", rest))
    return [{"name": name, "amount": round(amount, 2),
             "pct": round(amount / spent * 100, 1) if spent else 0}
            for name, amount in top]


def _pct_text(pct):
    return "over 500%" if pct >= 500 else f"{pct:.0f}%"


def _insights(spent, prev_spent, change_pct, income, by_category, prev_by_category, upcoming):
    insights = []

    if change_pct is not None and abs(change_pct) >= 10:
        direction = "more" if change_pct > 0 else "less"
        insights.append({
            "tone": "bad" if change_pct > 0 else "good",
            "text": f"You've spent {_pct_text(abs(change_pct))} {direction} than the same period last month "
                    f"({inr(abs(spent - prev_spent))} {direction}).",
        })

    spikes = []
    for name, amount in by_category.items():
        before = prev_by_category.get(name, 0.0)
        if amount >= MIN_INSIGHT_AMOUNT and before > 0:
            pct = (amount - before) / before * 100
            if pct >= SPIKE_PERCENT:
                spikes.append((amount - before, name, pct))
    for extra, name, pct in sorted(spikes, reverse=True)[:2]:
        insights.append({
            "tone": "bad",
            "text": f"{name} is up {_pct_text(pct)} vs last month ({inr(extra)} more).",
        })

    uncategorised = by_category.get("Uncategorised", 0.0)
    if spent > 0 and uncategorised >= MIN_INSIGHT_AMOUNT and uncategorised / spent >= 0.25:
        insights.append({
            "tone": "info",
            "text": f"{inr(uncategorised)} ({uncategorised / spent * 100:.0f}%) of your spending has no category yet. "
                    "Tag a few in Transactions and the app learns them.",
        })

    if income > 0:
        saved = income - spent
        if saved >= 0:
            insights.append({"tone": "good",
                             "text": f"You kept {saved / income * 100:.0f}% of your income ({inr(saved)} saved)."})
        else:
            insights.append({"tone": "bad",
                             "text": f"You spent {inr(-saved)} more than you earned this month."})

    soon = [u for u in upcoming if u["days_until"] <= 7]
    if soon:
        total = sum(u["amount"] for u in soon)
        names = ", ".join(u["merchant"] for u in soon[:3])
        insights.append({"tone": "info",
                         "text": f"{inr(total)} due in the next 7 days: {names}."})

    return insights[:5]


def get_dashboard(conn, month_start=None):
    bounds = conn.execute(text("""
        SELECT MIN(transaction_date) AS first_d, MAX(transaction_date) AS last_d
        FROM transactions WHERE is_split = FALSE
    """)).mappings().first()
    first = to_date(bounds["first_d"]) if bounds["first_d"] else None
    latest = to_date(bounds["last_d"]) if bounds["last_d"] else None

    if month_start is None:
        base = latest or date.today()
        month_start = date(base.year, base.month, 1)

    month_end = add_months(month_start, 1)
    prev_start = add_months(month_start, -1)
    days_in_month = calendar.monthrange(month_start.year, month_start.month)[1]
    prev_days = calendar.monthrange(prev_start.year, prev_start.month)[1]

    is_latest_month = latest is not None and (latest.year, latest.month) == (month_start.year, month_start.month)
    through_day = min(latest.day, days_in_month) if is_latest_month else days_in_month
    prev_through = min(through_day, prev_days)
    prev_compare_end = prev_start + timedelta(days=prev_through)

    spent = _total(conn, "debit", month_start, month_end)
    income = _total(conn, "credit", month_start, month_end)
    prev_spent = _total(conn, "debit", prev_start, prev_compare_end)
    prev_spent_full = _total(conn, "debit", prev_start, month_start)
    too_early = is_latest_month and through_day < MIN_COMPARE_DAYS
    change_pct = None if (prev_spent <= 0 or too_early) else round((spent - prev_spent) / prev_spent * 100, 1)

    by_category = _by_category(conn, month_start, month_end)
    prev_by_category = _by_category(conn, prev_start, prev_compare_end)

    accounts, net_worth = get_accounts_and_net_worth(conn)

    ref_date = latest or date.today()
    series = detect_recurring(load_rows(conn), ref_date)
    active_bills = [s for s in series if s["status"] == "active" and s["txn_type"] == "debit"]
    upcoming = [
        {k: v for k, v in s.items() if k != "transaction_ids"}
        for s in sorted(active_bills, key=lambda s: s["next_expected"])
        if s["days_until"] <= 30
    ][:5]

    try:
        from budgets import dashboard_summary   # local import: budgets imports this module
        budget_summary = dashboard_summary(conn, month_start)
    except Exception as exc:   # e.g. migration_stage4.sql not run yet; Overview must still load
        print("budgets summary skipped:", exc)
        budget_summary = None

    try:
        from health import dashboard_summary as health_summary
        health = health_summary(conn)
    except Exception as exc:
        print("health summary skipped:", exc)
        health = None

    try:
        from goals import dashboard_summary as goals_summary
        goals = goals_summary(conn)
    except Exception as exc:
        print("goals summary skipped:", exc)
        goals = None

    try:
        from idle import dashboard_summary as idle_summary
        idle = idle_summary(conn)
    except Exception as exc:
        print("idle cash skipped:", exc)
        idle = None

    return {
        "month": month_start.strftime("%Y-%m"),
        "month_label": f"{calendar.month_name[month_start.month]} {month_start.year}",
        "budgets": budget_summary,
        "health": health,
        "goals": goals,
        "idle": idle,
        "has_prev": first is not None and month_start > date(first.year, first.month, 1),
        "has_next": latest is not None and month_start < date(latest.year, latest.month, 1),
        "has_data": spent > 0 or income > 0,
        **get_freshness(conn),
        "net_worth": net_worth,
        "net_worth_history": get_net_worth_history(conn),
        "accounts": accounts,
        "spend": {
            "spent": round(spent, 2),
            "income": round(income, 2),
            "saved": round(income - spent, 2),
            "prev_spent": round(prev_spent, 2),
            "prev_spent_full": round(prev_spent_full, 2),
            "change_pct": change_pct,
            "through_day": through_day,
            "partial": is_latest_month and through_day < days_in_month,
            "days_in_month": days_in_month,
            "current_series": _daily_cumulative(conn, month_start, month_end, through_day, days_in_month),
            "previous_series": _daily_cumulative(conn, prev_start, month_start, prev_days, prev_days),
        },
        "top_categories": _top_categories(by_category, spent),
        "insights": _insights(spent, prev_spent, change_pct, income, by_category, prev_by_category, upcoming),
        "upcoming": upcoming,
        "monthly_commitments": round(sum(s["monthly_cost"] for s in active_bills), 2),
        "recent": _recent(conn),
    }
