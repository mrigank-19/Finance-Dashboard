"""Stage 4: monthly category budgets.

A budget row means "from this month onward, this category's limit is X" and it carries
forward until a newer row for the same category replaces it. A row with a NULL limit means
"budget stopped from this month". Because old rows are kept, past months are always judged
against the limit that was in force back then.

Spend uses the same rules as the dashboard: debits only, split originals hidden,
the Transfer category excluded.
"""
import calendar
from datetime import date
from math import ceil

from sqlalchemy import text

from dashboard import MIN_COMPARE_DAYS, TRANSFER_CATEGORY
from recurring import add_months, to_date

WARN_PCT = 85          # "getting close" from this share of the limit
HISTORY_MONTHS = 6     # months shown in the comparison view
SUGGEST_MONTHS = 3     # months averaged to suggest a limit


def _f(value):
    return float(value or 0)


# ------------------------------------------------------------------- rules

def _load_rules(conn):
    """category_id -> [(month_start, limit or None, rollover)], oldest first."""
    rows = conn.execute(text("""
        SELECT category_id, month_year, budget_limit, rollover
        FROM budgets ORDER BY month_year, budget_id
    """)).mappings().all()
    rules = {}
    for r in rows:
        if r["category_id"] is None or r["month_year"] is None:
            continue
        limit = None if r["budget_limit"] is None else _f(r["budget_limit"])
        rules.setdefault(r["category_id"], []).append((to_date(r["month_year"]), limit, bool(r["rollover"])))
    return rules


def _effective(rules, category_id, month_start):
    """(limit, rollover) in force for that month, or None when there is no budget."""
    current = None
    for start, limit, rollover in rules.get(category_id, []):
        if start <= month_start:
            current = (limit, rollover)
        else:
            break
    if current is None or current[0] is None:
        return None
    return current


# ------------------------------------------------------------------- spend

def _spend_by_category(conn, start, end):
    """category_id (None = uncategorised) -> total debit spend in [start, end)."""
    result = conn.execute(text("""
        SELECT t.category_id AS cid, SUM(t.amount) AS total
        FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.category_id
        WHERE t.is_split = FALSE AND t.txn_type = 'debit'
          AND (c.category_name IS NULL OR c.category_name <> :transfer)
          AND t.transaction_date >= :start AND t.transaction_date < :end
        GROUP BY t.category_id
    """), {"transfer": TRANSFER_CATEGORY, "start": start.isoformat(), "end": end.isoformat()})
    return {r["cid"]: _f(r["total"]) for r in result.mappings()}


class _SpendCache:
    def __init__(self, conn):
        self.conn = conn
        self.months = {}

    def get(self, month_start):
        if month_start not in self.months:
            self.months[month_start] = _spend_by_category(self.conn, month_start, add_months(month_start, 1))
        return self.months[month_start]


# ---------------------------------------------------------------- one month

def _month_budgets(rules, month_start, cache):
    """Every active budget of that month with its limit (incl. any rollover) and spend."""
    spend = cache.get(month_start)
    prev_start = add_months(month_start, -1)
    prev_spend = cache.get(prev_start)
    out = {}
    for cid in rules:
        eff = _effective(rules, cid, month_start)
        if eff is None:
            continue
        base, rollover = eff
        prev_eff = _effective(rules, cid, prev_start)
        carried = 0.0
        if rollover and prev_eff is not None:
            carried = max(0.0, prev_eff[0] - prev_spend.get(cid, 0.0))
        out[cid] = {
            "base": base,
            "carried": carried,
            "limit": base + carried,
            "rollover": rollover,
            "spent": spend.get(cid, 0.0),
            "prev_limit": prev_eff[0] if prev_eff else None,
            "prev_spent": prev_spend.get(cid, 0.0),
        }
    return out


def _status(spent, limit, projected):
    if limit <= 0:
        return "over" if spent > 0 else "ok"
    if spent > limit:
        return "over"
    if spent / limit * 100 >= WARN_PCT or (projected is not None and projected > limit):
        return "warn"
    return "ok"


def _ceil_to(value, step):
    return int(ceil(value / step) * step)


# ---------------------------------------------------------------- overview

def get_budget_overview(conn, month_start=None):
    bounds = conn.execute(text("""
        SELECT MIN(transaction_date) AS first_d, MAX(transaction_date) AS last_d
        FROM transactions WHERE is_split = FALSE
    """)).mappings().first()
    first = to_date(bounds["first_d"]) if bounds["first_d"] else None
    latest = to_date(bounds["last_d"]) if bounds["last_d"] else None

    if month_start is None:
        base = latest or date.today()
        month_start = date(base.year, base.month, 1)

    days_in_month = calendar.monthrange(month_start.year, month_start.month)[1]
    is_latest = latest is not None and (latest.year, latest.month) == (month_start.year, month_start.month)
    partial = is_latest and latest.day < days_in_month
    through_day = min(latest.day, days_in_month) if is_latest else days_in_month
    days_left = days_in_month - through_day if partial else 0

    rules = _load_rules(conn)
    cache = _SpendCache(conn)
    names = {r["category_id"]: r["category_name"] for r in
             conn.execute(text("SELECT category_id, category_name FROM categories")).mappings()}

    # ---- this month's budgets
    items = []
    for cid, b in _month_budgets(rules, month_start, cache).items():
        limit, spent = b["limit"], b["spent"]
        projected = None
        if partial and through_day >= MIN_COMPARE_DAYS:
            projected = spent / through_day * days_in_month
        remaining = limit - spent
        items.append({
            "category_id": cid,
            "category": names.get(cid, "Unknown"),
            "limit": round(limit, 2),
            "base_limit": round(b["base"], 2),
            "carried": round(b["carried"], 2),
            "rollover": b["rollover"],
            "spent": round(spent, 2),
            "remaining": round(remaining, 2),
            "pct": round(spent / limit * 100, 1) if limit > 0 else 0,
            "status": _status(spent, limit, projected),
            "projected": round(projected, 2) if projected is not None else None,
            "daily_left": round(remaining / days_left, 2) if days_left > 0 and remaining > 0 else None,
            "last_month": {
                "spent": round(b["prev_spent"], 2),
                "limit": round(b["prev_limit"], 2) if b["prev_limit"] is not None else None,
            },
        })
    items.sort(key=lambda i: (-i["pct"], i["category"]))

    all_spend = cache.get(month_start)
    total_spent_all = sum(all_spend.values())
    budgeted = sum(i["limit"] for i in items)
    spent_budgeted = sum(i["spent"] for i in items)
    summary = None
    if items:
        summary = {
            "budgeted": round(budgeted, 2),
            "spent": round(spent_budgeted, 2),
            "remaining": round(budgeted - spent_budgeted, 2),
            "pct": round(spent_budgeted / budgeted * 100, 1) if budgeted > 0 else 0,
            "status": _status(spent_budgeted, budgeted, (spent_budgeted / through_day * days_in_month)
                              if partial and through_day >= MIN_COMPARE_DAYS else None),
            "unbudgeted_spent": round(max(0.0, total_spent_all - spent_budgeted), 2),
            "over_count": sum(1 for i in items if i["status"] == "over"),
            "warn_count": sum(1 for i in items if i["status"] == "warn"),
            "daily_left": round((budgeted - spent_budgeted) / days_left, 2)
            if days_left > 0 and budgeted > spent_budgeted else None,
        }

    # ---- categories that could still get a budget, with a suggested limit
    first_month = date(first.year, first.month, 1) if first else None
    back = [add_months(month_start, -k) for k in range(1, SUGGEST_MONTHS + 1)]
    back = [m for m in back if first_month is not None and m >= first_month]
    available = []
    for cid, name in names.items():
        if name == TRANSFER_CATEGORY or _effective(rules, cid, month_start) is not None:
            continue
        avg = sum(cache.get(m).get(cid, 0.0) for m in back) / len(back) if back else 0.0
        available.append({
            "category_id": cid,
            "name": name,
            "avg_spend": round(avg, 2),
            "suggested": _ceil_to(avg, 100) if avg > 0 else None,
        })
    available.sort(key=lambda a: (-a["avg_spend"], a["name"]))

    # ---- last months: budget vs spend (judged against the limit in force back then)
    history = []
    for k in range(HISTORY_MONTHS - 1, -1, -1):
        m = add_months(month_start, -k)
        if first_month is None or m < first_month:
            continue
        mb = _month_budgets(rules, m, cache)
        history.append({
            "month": m.strftime("%Y-%m"),
            "label": calendar.month_abbr[m.month],
            "budgeted": round(sum(b["limit"] for b in mb.values()), 2),
            "spent": round(sum(b["spent"] for b in mb.values()), 2),
            "over_count": sum(1 for b in mb.values() if b["spent"] > b["limit"]),
        })

    return {
        "month": month_start.strftime("%Y-%m"),
        "month_label": f"{calendar.month_name[month_start.month]} {month_start.year}",
        "has_prev": first_month is not None and month_start > first_month,
        "has_next": latest is not None and month_start < date(latest.year, latest.month, 1),
        "partial": partial,
        "through_day": through_day,
        "days_in_month": days_in_month,
        "days_left": days_left,
        "summary": summary,
        "budgets": items,
        "available": available,
        "history": history,
    }


# ------------------------------------------------------------------ changes

def set_budget(conn, category_id, month_start, amount, rollover):
    """Create or change a budget from month_start onward. Returns an error message or None."""
    row = conn.execute(text("SELECT category_name FROM categories WHERE category_id = :c"),
                       {"c": category_id}).mappings().first()
    if row is None:
        return "That category does not exist."
    if row["category_name"] == TRANSFER_CATEGORY:
        return "Transfers are not spending, so they can't have a budget."

    params = {"c": category_id, "m": month_start.isoformat(), "amount": amount, "rollover": bool(rollover)}
    ids = conn.execute(text("SELECT budget_id FROM budgets WHERE category_id = :c AND month_year = :m "
                            "ORDER BY budget_id"), params).scalars().all()
    if ids:
        conn.execute(text("UPDATE budgets SET budget_limit = :amount, rollover = :rollover "
                          "WHERE budget_id = :id"), {**params, "id": ids[0]})
        for extra in ids[1:]:
            conn.execute(text("DELETE FROM budgets WHERE budget_id = :id"), {"id": extra})
    else:
        conn.execute(text("INSERT INTO budgets (category_id, month_year, budget_limit, rollover) "
                          "VALUES (:c, :m, :amount, :rollover)"), params)
    conn.commit()
    return None


def remove_budget(conn, category_id, month_start):
    """Stop a budget from month_start onward (earlier months keep their history)."""
    params = {"c": category_id, "m": month_start.isoformat()}
    conn.execute(text("DELETE FROM budgets WHERE category_id = :c AND month_year = :m"), params)
    rules = _load_rules(conn)
    if _effective(rules, category_id, month_start) is not None:
        # an older limit would still apply, so mark "stopped" from this month
        conn.execute(text("INSERT INTO budgets (category_id, month_year, budget_limit, rollover) "
                          "VALUES (:c, :m, NULL, FALSE)"), params)
    conn.commit()


def dashboard_summary(conn, month_start):
    """Small version for the Overview page, or None when no budgets exist."""
    overview = get_budget_overview(conn, month_start)
    if overview["summary"] is None:
        return None
    return {
        **{k: overview["summary"][k] for k in ("budgeted", "spent", "remaining", "pct", "status",
                                                "over_count", "warn_count")},
        "count": len(overview["budgets"]),
        "top": [{"category": i["category"], "spent": i["spent"], "limit": i["limit"],
                 "pct": i["pct"], "status": i["status"]} for i in overview["budgets"][:3]],
    }
