import calendar
from collections import defaultdict
from datetime import date, timedelta
from statistics import median

from sqlalchemy import bindparam, text

# name, min gap (days), max gap (days), months to add for the next date
PERIODS = [
    ("weekly", 6, 8, None),
    ("monthly", 26, 35, 1),
    ("quarterly", 85, 95, 3),
    ("yearly", 355, 375, 12),
]

MIN_OCCURRENCES = 3
MIN_REGULAR_GAPS = 0.75  # share of gaps that must fit the period
AMOUNT_TOLERANCE = 0.15  # +-15% around the typical amount counts as "same amount"
MIN_SAME_AMOUNT = 0.70


def to_date(value):
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def add_months(d, months):
    month_index = d.year * 12 + (d.month - 1) + months
    year, month = divmod(month_index, 12)
    month += 1
    day = min(d.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def monthly_cost(amount, frequency):
    if frequency == "weekly":
        return amount * 52 / 12
    if frequency == "quarterly":
        return amount / 3
    if frequency == "yearly":
        return amount / 12
    return amount


def detect_recurring(rows, ref_date):
    """rows: dicts with transaction_id, account_id, merchant, txn_type, amount,
    transaction_date (+ optional account_name, category_name).
    Returns one dict per detected recurring series."""
    groups = defaultdict(list)
    for r in rows:
        if not r.get("merchant"):
            continue
        key = (r["account_id"], r["merchant"].strip().lower(), r["txn_type"])
        groups[key].append(r)

    found = []
    for (account_id, _merchant, txn_type), items in groups.items():
        items.sort(key=lambda r: (to_date(r["transaction_date"]), r["transaction_id"]))

        # several rows on one day (split parts, two orders) count as one payment
        per_day = defaultdict(float)
        for r in items:
            per_day[to_date(r["transaction_date"])] += float(r["amount"])
        dates = sorted(per_day)
        if len(dates) < MIN_OCCURRENCES:
            continue

        gaps = [(b - a).days for a, b in zip(dates, dates[1:])]
        typical_gap = median(gaps)
        period = next((p for p in PERIODS if p[1] <= typical_gap <= p[2]), None)
        if period is None:
            continue
        frequency, low, high, months = period
        if sum(low <= g <= high for g in gaps) / len(gaps) < MIN_REGULAR_GAPS:
            continue

        amounts = [per_day[d] for d in dates]
        typical = median(amounts)
        same = sum(abs(a - typical) <= AMOUNT_TOLERANCE * typical for a in amounts)
        fixed_amount = typical > 0 and same / len(amounts) >= MIN_SAME_AMOUNT
        # weekly spend that varies is just a habit (a canteen, a cab), not a subscription
        if frequency == "weekly" and not fixed_amount:
            continue

        last = dates[-1]
        next_expected = last + timedelta(days=7) if months is None else add_months(last, months)
        grace = 3 if frequency == "weekly" else 10
        days_until = (next_expected - ref_date).days
        status = "active" if days_until >= -grace else "lapsed"

        latest = items[-1]
        found.append({
            "merchant": latest["merchant"],
            "account_id": account_id,
            "account_name": latest.get("account_name"),
            "category_name": latest.get("category_name"),
            "txn_type": txn_type,
            "frequency": frequency,
            "amount": round(typical, 2),
            "fixed_amount": fixed_amount,
            "occurrences": len(dates),
            "first_date": dates[0].isoformat(),
            "last_date": last.isoformat(),
            "next_expected": next_expected.isoformat(),
            "days_until": days_until,
            "status": status,
            "monthly_cost": round(monthly_cost(typical, frequency), 2),
            "transaction_ids": [r["transaction_id"] for r in items],
        })

    active = sorted((s for s in found if s["status"] == "active"), key=lambda s: s["next_expected"])
    lapsed = sorted((s for s in found if s["status"] == "lapsed"), key=lambda s: s["last_date"], reverse=True)
    return active + lapsed


def load_rows(conn):
    result = conn.execute(text("""
        SELECT t.transaction_id, t.account_id, a.account_name, t.merchant,
               t.txn_type, t.amount, t.transaction_date, c.category_name
        FROM transactions t
        LEFT JOIN accounts a ON t.account_id = a.account_id
        LEFT JOIN categories c ON t.category_id = c.category_id
        WHERE t.is_split = FALSE AND t.merchant IS NOT NULL
          AND (c.category_name IS NULL OR c.category_name <> 'Transfer')
    """))
    return [dict(row._mapping) for row in result]


def get_reference_date(conn):
    """The newest transaction date, so 'upcoming' still makes sense when the
    last statement import is a few days old."""
    latest = conn.execute(
        text("SELECT MAX(transaction_date) FROM transactions WHERE is_split = FALSE")
    ).scalar()
    return to_date(latest) if latest else date.today()


def get_freshness(conn):
    """How old the newest transaction is. The dashboard warns when it is stale."""
    through = get_reference_date(conn)
    return {"data_through": through.isoformat(), "stale_days": max(0, (date.today() - through).days)}


def get_recurring(conn):
    return detect_recurring(load_rows(conn), get_reference_date(conn))


def apply_recurring(conn):
    """Flag every transaction of every detected series as recurring.
    Only ever sets the flag, so manual flags are never undone."""
    series = get_recurring(conn)
    ids = [i for s in series for i in s["transaction_ids"]]

    flag_query = text(
        "UPDATE transactions SET is_recurring = TRUE WHERE transaction_id IN :ids"
    ).bindparams(bindparam("ids", expanding=True))

    for start in range(0, len(ids), 500):
        conn.execute(flag_query, {"ids": ids[start:start + 500]})
    conn.commit()
    return len(series), len(ids)
