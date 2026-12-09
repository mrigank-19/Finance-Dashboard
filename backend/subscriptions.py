"""Stage 7a: subscription audit.

Built on the recurring-payment detection (recurring.py): a subscription is a recurring debit
with a fixed amount (a varying bill such as electricity is a bill, not a subscription).
Loan EMIs you track on the Loans page and merchants you marked "not a subscription"
are left out. The app only sees payments, never usage, so "dormant" means the charges stopped.
"""
from collections import defaultdict
from statistics import median

from sqlalchemy import text

from loans import EMI_WORDS
from recurring import detect_recurring, get_reference_date, load_rows, to_date

DORMANT_DAYS = 60        # no charge for this long: it looks cancelled (or billing moved)
PRICE_CHANGE_PCT = 3     # a latest charge this far from the usual amount is flagged
PER_YEAR = {"weekly": 52, "monthly": 12, "quarterly": 4, "yearly": 1}


def _ignored(conn):
    """(set of hidden merchants, whether the table exists)."""
    try:
        rows = conn.execute(text("SELECT merchant FROM subscription_ignores")).scalars().all()
        return {r.lower() for r in rows}, True
    except Exception:
        return set(), False


def _loan_merchants(conn):
    try:
        rows = conn.execute(text("SELECT emi_merchant FROM loans WHERE emi_merchant IS NOT NULL")).scalars().all()
        return {r.strip().lower() for r in rows}
    except Exception:
        return set()


def _price_change(series, by_id):
    """Latest charge vs the usual earlier amount, or None."""
    per_day = defaultdict(float)
    for tid in series["transaction_ids"]:
        row = by_id.get(tid)
        if row:
            per_day[to_date(row["transaction_date"])] += float(row["amount"])
    amounts = [per_day[d] for d in sorted(per_day)]
    if len(amounts) < 3:
        return None
    before, latest = median(amounts[:-1]), amounts[-1]
    if before <= 0:
        return None
    pct = (latest - before) / before * 100
    if abs(pct) < PRICE_CHANGE_PCT:
        return None
    return {"from": round(before, 2), "to": round(latest, 2), "pct": round(pct, 1)}


def get_subscriptions(conn):
    rows = load_rows(conn)
    ref = get_reference_date(conn)
    by_id = {r["transaction_id"]: r for r in rows}
    hidden, ready = _ignored(conn)
    skip = _loan_merchants(conn)

    found, hidden_list, emi_like = [], [], []
    for s in detect_recurring(rows, ref):
        if s["txn_type"] != "debit" or not s["fixed_amount"] or s["frequency"] not in PER_YEAR:
            continue
        key = s["merchant"].strip().lower()
        if key in skip:
            continue
        if key in hidden:
            hidden_list.append(s["merchant"])
            continue
        if any(w in key for w in EMI_WORDS):      # "Bajaj Finserv EMI" is a loan, not a subscription
            emi_like.append(s["merchant"])
            continue
        since = (ref - to_date(s["last_date"])).days
        status = "active" if s["status"] == "active" else ("dormant" if since >= DORMANT_DAYS else "overdue")
        annual = s["amount"] * PER_YEAR[s["frequency"]]
        found.append({
            "merchant": s["merchant"],
            "category": s.get("category_name"),
            "account_name": s.get("account_name"),
            "frequency": s["frequency"],
            "amount": s["amount"],
            "monthly_cost": round(annual / 12, 2),
            "annual_cost": round(annual, 2),
            "occurrences": s["occurrences"],
            "first_date": s["first_date"],
            "last_date": s["last_date"],
            "next_expected": s["next_expected"],
            "days_since_last": since,
            "status": status,
            "price_change": _price_change(s, by_id) if status != "dormant" else None,
        })

    found.sort(key=lambda x: ({"active": 0, "overdue": 1, "dormant": 2}[x["status"]], -x["annual_cost"]))
    counted = [x for x in found if x["status"] != "dormant"]
    annual = sum(x["annual_cost"] for x in counted)
    dormant = [x for x in found if x["status"] == "dormant"]

    insights = []
    if counted:
        top = max(counted, key=lambda x: x["annual_cost"])
        if len(counted) > 1 and annual > 0:
            insights.append({"tone": "info", "text":
                f"{top['merchant']} is the biggest at ₹{top['annual_cost']:,.0f} a year "
                f"({top['annual_cost'] / annual * 100:.0f}% of the total)."})
        for x in counted:
            pc = x["price_change"]
            if pc and pc["pct"] > 0:
                insights.append({"tone": "bad", "text":
                    f"{x['merchant']} went up from ₹{pc['from']:,.0f} to ₹{pc['to']:,.0f} (+{pc['pct']}%)."})
    if dormant:
        saved = sum(x["annual_cost"] for x in dormant)
        insights.append({"tone": "good", "text":
            f"{len(dormant)} stopped charging (about ₹{saved:,.0f} a year no longer leaves your account)."})

    if emi_like:
        insights.append({"tone": "info", "text":
            f"{', '.join(emi_like)} looks like a loan EMI, so it's left out here. Track it on the Loans page."})

    return {
        "ready": ready,
        "summary": {
            "count": len(counted),
            "monthly": round(annual / 12, 2),
            "annual": round(annual, 2),
            "dormant_count": len(dormant),
            "overdue_count": sum(1 for x in counted if x["status"] == "overdue"),
        },
        "subscriptions": found,
        "hidden": sorted(hidden_list, key=str.lower),
        "insights": insights[:5],
        "reference_date": ref.isoformat(),
    }


def hide_subscription(conn, merchant):
    key = (merchant or "").strip().lower()
    if not key:
        return "Missing merchant."
    exists = conn.execute(text("SELECT COUNT(*) FROM subscription_ignores WHERE merchant = :m"), {"m": key}).scalar()
    if not exists:
        conn.execute(text("INSERT INTO subscription_ignores (merchant) VALUES (:m)"), {"m": key[:100]})
        conn.commit()
    return None


def unhide_subscription(conn, merchant):
    conn.execute(text("DELETE FROM subscription_ignores WHERE merchant = :m"), {"m": (merchant or "").strip().lower()})
    conn.commit()
    return None
