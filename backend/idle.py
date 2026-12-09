"""Stage 8b: idle cash detector.

An account's money counts as idle when it has stayed there for a while:
    1. rebuild the end-of-day balance for the last N days from today's balance and the transactions
         balance(day) = today's balance - credits after that day + debits after that day
    2. the lowest balance in that window is the money that never moved
    3. keep a cushion for everyday spending (one month of average spend by default)
    4. what is left, rounded down to the nearest 1,000, is idle
The yearly gain is idle * (liquid fund rate - the account's own rate). The two rates are rough,
fixed assumptions, not live quotes.
"""
import math
from datetime import date, timedelta

from sqlalchemy import text

from recurring import to_date

SAVINGS_RATE = 3.0          # typical savings account interest, % a year
LIQUID_RATE = 6.5           # typical liquid fund return, % a year (not guaranteed)
DEFAULT_MIN_IDLE = 25_000   # flag an account when at least this much is idle
DEFAULT_DAYS = 30           # ... for at least this many days
DEFAULT_BUFFER_MONTHS = 1.0 # months of spending kept untouched
STALE_DAYS = 14             # warn when an account's newest transaction is older than this
ROUND_TO = 1000


def _f(value):
    return float(value or 0)


def _avg_spend(conn):
    try:
        from health import monthly_flow
        flow = monthly_flow(conn)
        return flow["avg_spend"]
    except Exception as exc:
        print("average spend skipped:", exc)
        return None


def _bank_accounts(conn):
    return conn.execute(text("""
        SELECT account_id, account_name, current_balance, interest_rate
        FROM accounts
        WHERE account_type = 'bank' AND current_balance IS NOT NULL
        ORDER BY account_id
    """)).mappings().all()


def _lowest_balance(conn, account, days, today):
    """(lowest end-of-day balance in the window, newest transaction date, transactions in the window)"""
    start = today - timedelta(days=days)
    rows = conn.execute(text("""
        SELECT transaction_date AS d, txn_type AS t, amount
        FROM transactions
        WHERE account_id = :a AND is_split = FALSE AND transaction_date > :start
    """), {"a": account["account_id"], "start": start}).mappings().all()

    # net change per day (credit +, debit -)
    change = {}
    for r in rows:
        d = to_date(r["d"])
        change[d] = change.get(d, 0.0) + (_f(r["amount"]) if r["t"] == "credit" else -_f(r["amount"]))

    last = conn.execute(text("""
        SELECT MAX(transaction_date) FROM transactions WHERE account_id = :a AND is_split = FALSE
    """), {"a": account["account_id"]}).scalar()

    balance = _f(account["current_balance"])
    lowest = balance
    day = today
    for _ in range(days + 1):
        lowest = min(lowest, balance)
        balance -= change.get(day, 0.0)      # step back to the end of the previous day
        day -= timedelta(days=1)
    return lowest, (to_date(last) if last else None), len(rows)


def _best_use_of_cash(conn):
    """If a loan costs more than a liquid fund earns, paying it down beats investing the idle money."""
    try:
        rows = conn.execute(text("SELECT loan_name, annual_rate FROM loans ORDER BY annual_rate DESC")).mappings().all()
    except Exception:
        return None
    try:
        cards = conn.execute(text("SELECT card_name, apr FROM credit_cards WHERE balance > 0 ORDER BY apr DESC")).mappings().all()
    except Exception:
        cards = []
    best = None
    if cards:
        best = {"name": cards[0]["card_name"], "rate": _f(cards[0]["apr"]), "kind": "card"}
    for r in rows:
        if best is None or _f(r["annual_rate"]) > best["rate"]:
            best = {"name": r["loan_name"], "rate": _f(r["annual_rate"]), "kind": "loan"}
        break
    if best and best["rate"] > LIQUID_RATE:
        return best
    return None


def get_idle(conn, min_idle=DEFAULT_MIN_IDLE, days=DEFAULT_DAYS, buffer_months=DEFAULT_BUFFER_MONTHS):
    min_idle = max(0.0, min(float(min_idle), 100_000_000))
    days = int(max(7, min(int(days), 180)))
    buffer_months = max(0.0, min(float(buffer_months), 12.0))
    today = date.today()

    avg_spend = _avg_spend(conn)
    buffer = (avg_spend or 0.0) * buffer_months

    found = []
    for acct in _bank_accounts(conn):
        lowest, last_txn, n_txn = _lowest_balance(conn, acct, days, today)
        found.append({"acct": acct, "lowest": max(0.0, lowest), "last": last_txn, "n": n_txn})

    # the cushion belongs to the account you spend from: the busiest one first
    left = buffer
    for item in sorted(found, key=lambda i: -i["n"]):
        kept = min(left, item["lowest"])
        item["kept"] = kept
        left -= kept

    accounts = []
    for item in found:
        acct = item["acct"]
        idle = math.floor(max(0.0, item["lowest"] - item["kept"]) / ROUND_TO) * ROUND_TO
        rate = _f(acct["interest_rate"]) if acct["interest_rate"] is not None else SAVINGS_RATE
        gain = idle * max(0.0, LIQUID_RATE - rate) / 100
        stale_days = (today - item["last"]).days if item["last"] else None
        accounts.append({
            "account_id": acct["account_id"],
            "account_name": acct["account_name"],
            "balance": round(_f(acct["current_balance"]), 2),
            "lowest_balance": round(item["lowest"], 2),
            "kept": round(item["kept"], 2),
            "idle": idle,
            "flagged": idle >= min_idle and idle > 0,
            "rate": rate,
            "yearly_gain": round(gain),
            "last_txn": item["last"].isoformat() if item["last"] else None,
            "stale": stale_days is not None and stale_days > STALE_DAYS,
        })

    flagged = [a for a in accounts if a["flagged"]]
    return {
        "ready": True,
        "accounts": accounts,
        "flagged_count": len(flagged),
        "idle_total": sum(a["idle"] for a in flagged),
        "yearly_gain": sum(a["yearly_gain"] for a in flagged),
        "params": {"min_idle": min_idle, "days": days, "buffer_months": buffer_months},
        "avg_spend": None if avg_spend is None else round(avg_spend),
        "buffer": round(buffer),
        "rates": {"savings": SAVINGS_RATE, "liquid": LIQUID_RATE},
        "better_use": _best_use_of_cash(conn),
    }


def dashboard_summary(conn):
    """A one-line nudge for the Overview, or None when nothing is idle."""
    data = get_idle(conn)
    if not data["flagged_count"]:
        return None
    top = max((a for a in data["accounts"] if a["flagged"]), key=lambda a: a["idle"])
    return {"idle_total": data["idle_total"], "yearly_gain": data["yearly_gain"],
            "account_name": top["account_name"], "days": data["params"]["days"],
            "better_use": data["better_use"]}
