"""Stage 9: reports and insights.

Every number follows the same rules as the Overview and Budgets:
debits are spending, credits are income, `is_split = FALSE` (split parts count, the original does not),
and anything categorised "Transfer" is left out (moving your own money is not spending or earning).

A report covers a date range (both ends included). It is compared with the range of the same length
right before it. Trends look at the last few calendar months.
"""
import calendar
import csv
import io
from datetime import date, timedelta

from sqlalchemy import text

from dashboard import TRANSFER_CATEGORY, _by_category, _total, inr
from recurring import add_months, to_date

MAX_RANGE_DAYS = 3660          # ten years
DAILY_CHART_MAX_DAYS = 62      # longer reports chart by month instead of by day
TOP_MERCHANTS = 8
TOP_BIGGEST = 5
MIN_CHANGE_AMOUNT = 500        # ignore tiny categories when talking about changes
BIG_CHANGE_PCT = 25
TREND_CATEGORIES = 5           # categories shown separately in the trend chart, the rest become "Other"


def _f(value):
    return float(value or 0)


def _pct(new, old):
    if not old:
        return None
    return round((new - old) / old * 100, 1)


def _bounds(conn):
    row = conn.execute(text("""
        SELECT MIN(transaction_date) AS first_d, MAX(transaction_date) AS last_d
        FROM transactions WHERE is_split = FALSE
    """)).mappings().first()
    first = to_date(row["first_d"]) if row["first_d"] else None
    last = to_date(row["last_d"]) if row["last_d"] else None
    return first, last


def default_range(conn):
    """The calendar month of your newest transaction, as two ISO strings."""
    _, last = _bounds(conn)
    last = last or date.today()
    end = date(last.year, last.month, calendar.monthrange(last.year, last.month)[1])
    return date(last.year, last.month, 1).isoformat(), end.isoformat()


def parse_range(start, end):
    """(error, start_date, end_date) from two ISO strings."""
    try:
        s, e = to_date(start), to_date(end)
    except Exception:
        return "Pick a valid start and end date.", None, None
    if s > e:
        return "The start date is after the end date.", None, None
    if (e - s).days > MAX_RANGE_DAYS:
        return "That range is longer than ten years.", None, None
    return None, s, e


# ----------------------------------------------------------- one report

def _label(s, e):
    if s.day == 1 and e == date(e.year, e.month, calendar.monthrange(e.year, e.month)[1]) and (s.year, s.month) == (e.year, e.month):
        return f"{calendar.month_name[s.month]} {s.year}"
    return f"{s.day} {calendar.month_abbr[s.month]} {s.year} to {e.day} {calendar.month_abbr[e.month]} {e.year}"


def _top_merchants(conn, s, e_excl):
    rows = conn.execute(text("""
        SELECT t.merchant AS name, SUM(t.amount) AS total, COUNT(*) AS n
        FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.category_id
        WHERE t.is_split = FALSE AND t.txn_type = 'debit' AND t.merchant IS NOT NULL AND t.merchant <> ''
          AND (c.category_name IS NULL OR c.category_name <> :transfer)
          AND t.transaction_date >= :s AND t.transaction_date < :e
        GROUP BY t.merchant ORDER BY total DESC
    """), {"transfer": TRANSFER_CATEGORY, "s": s.isoformat(), "e": e_excl.isoformat()}).mappings().all()
    return [{"name": r["name"], "amount": round(_f(r["total"]), 2), "count": r["n"]} for r in rows[:TOP_MERCHANTS]]


def _biggest(conn, s, e_excl):
    rows = conn.execute(text("""
        SELECT t.transaction_date AS d, t.amount, t.merchant, t.description, c.category_name AS category, a.account_name
        FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.category_id
        LEFT JOIN accounts a ON t.account_id = a.account_id
        WHERE t.is_split = FALSE AND t.txn_type = 'debit'
          AND (c.category_name IS NULL OR c.category_name <> :transfer)
          AND t.transaction_date >= :s AND t.transaction_date < :e
        ORDER BY t.amount DESC, t.transaction_id
        LIMIT :n
    """), {"transfer": TRANSFER_CATEGORY, "s": s.isoformat(), "e": e_excl.isoformat(), "n": TOP_BIGGEST}).mappings().all()
    return [{"date": to_date(r["d"]).isoformat(), "amount": round(_f(r["amount"]), 2),
             "name": r["merchant"] or (r["description"] or "")[:40], "category": r["category"] or "Uncategorised",
             "account": r["account_name"]} for r in rows]


def _income_sources(conn, s, e_excl):
    rows = conn.execute(text("""
        SELECT c.category_name AS name, SUM(t.amount) AS total
        FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.category_id
        WHERE t.is_split = FALSE AND t.txn_type = 'credit'
          AND (c.category_name IS NULL OR c.category_name <> :transfer)
          AND t.transaction_date >= :s AND t.transaction_date < :e
        GROUP BY c.category_name ORDER BY total DESC
    """), {"transfer": TRANSFER_CATEGORY, "s": s.isoformat(), "e": e_excl.isoformat()}).mappings().all()
    return [{"name": r["name"] or "Uncategorised", "amount": round(_f(r["total"]), 2)} for r in rows]


def _spend_by_day(conn, s, e_excl):
    rows = conn.execute(text("""
        SELECT t.transaction_date AS d, SUM(t.amount) AS total, COUNT(*) AS n
        FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.category_id
        WHERE t.is_split = FALSE AND t.txn_type = 'debit'
          AND (c.category_name IS NULL OR c.category_name <> :transfer)
          AND t.transaction_date >= :s AND t.transaction_date < :e
        GROUP BY t.transaction_date
    """), {"transfer": TRANSFER_CATEGORY, "s": s.isoformat(), "e": e_excl.isoformat()}).mappings().all()
    return {to_date(r["d"]): (_f(r["total"]), r["n"]) for r in rows}


def _txn_count(conn, s, e_excl):
    return conn.execute(text("""
        SELECT COUNT(*) FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.category_id
        WHERE t.is_split = FALSE AND t.txn_type = 'debit'
          AND (c.category_name IS NULL OR c.category_name <> :transfer)
          AND t.transaction_date >= :s AND t.transaction_date < :e
    """), {"transfer": TRANSFER_CATEGORY, "s": s.isoformat(), "e": e_excl.isoformat()}).scalar() or 0


def _chart(by_day, s, e):
    """Spending per day for short reports, per month for long ones."""
    days = (e - s).days + 1
    if days <= DAILY_CHART_MAX_DAYS:
        return {"unit": "day", "points": [
            {"label": (s + timedelta(days=i)).isoformat(), "amount": round(by_day.get(s + timedelta(days=i), (0, 0))[0], 2)}
            for i in range(days)]}
    buckets = {}
    for d, (amount, _) in by_day.items():
        key = (d.year, d.month)
        buckets[key] = buckets.get(key, 0.0) + amount
    out = []
    cur = date(s.year, s.month, 1)
    while cur <= e:
        out.append({"label": cur.strftime("%Y-%m"), "amount": round(buckets.get((cur.year, cur.month), 0.0), 2)})
        cur = add_months(cur, 1)
    return {"unit": "month", "points": out}


def _insights(totals, prev, categories, income_sources, uncategorised_pct, days):
    out = []
    income, spend = totals["income"], totals["spend"]
    rate = totals["savings_rate"]
    if income > 0 and rate is not None:
        if rate >= 20:
            out.append({"tone": "good", "text": f"You kept {rate:g}% of your income, at or above the usual 20% target."})
        elif rate >= 0:
            out.append({"tone": "info", "text": f"You kept {rate:g}% of your income. A common target is 20%."})
        else:
            out.append({"tone": "bad", "text": f"You spent {inr(-totals['saved'])} more than you earned in this period."})
    elif spend > 0:
        out.append({"tone": "info", "text": "No income was recorded in this period, so there is no savings rate."})
    if categories:
        top = categories[0]
        out.append({"tone": "info", "text": f"{top['name']} was your biggest category at {inr(top['amount'])} ({top['pct']:g}% of spending)."})
    if prev["spend"] > 0 and spend > 0:
        change = _pct(spend, prev["spend"])
        if change is not None and abs(change) >= 5:
            if change >= 300:
                how = f"about {spend / prev['spend']:.0f} times what you spent"
            else:
                how = f"{abs(change):g}% {'more' if change > 0 else 'less'} than"
            out.append({"tone": "bad" if change > 0 else "good",
                        "text": f"You spent {how} in the previous {days} days ({inr(prev['spend'])})."})
    movers = [c for c in categories if c["change_pct"] is not None and abs(c["amount"] - c["prev_amount"]) >= MIN_CHANGE_AMOUNT
              and abs(c["change_pct"]) >= BIG_CHANGE_PCT]
    if movers:
        m = max(movers, key=lambda c: abs(c["amount"] - c["prev_amount"]))
        word = "up" if m["amount"] > m["prev_amount"] else "down"
        size = f"{abs(m['change_pct']):g}%" if abs(m["change_pct"]) < 300 else f"{m['amount'] / m['prev_amount']:.0f}x"
        out.append({"tone": "bad" if word == "up" else "good",
                    "text": f"{m['name']} is {word} {size} on the previous period ({inr(m['prev_amount'])} to {inr(m['amount'])})."})
    if uncategorised_pct >= 10:
        out.append({"tone": "info", "text": f"{uncategorised_pct:g}% of spending has no category, so the breakdown is incomplete. Tag those in Transactions."})
    return out


def get_report(conn, start, end):
    """The full report for the date range [start, end], both included."""
    first, last = _bounds(conn)
    e_excl = end + timedelta(days=1)
    days = (end - start).days + 1
    prev_end_excl = start
    prev_start = start - timedelta(days=days)

    income = _total(conn, "credit", start, e_excl)
    spend = _total(conn, "debit", start, e_excl)
    p_income = _total(conn, "credit", prev_start, prev_end_excl)
    p_spend = _total(conn, "debit", prev_start, prev_end_excl)
    saved = income - spend
    totals = {
        "income": round(income, 2), "spend": round(spend, 2), "saved": round(saved, 2),
        "savings_rate": round(saved / income * 100, 1) if income > 0 else None,
        "txn_count": _txn_count(conn, start, e_excl),
        "avg_per_day": round(spend / days, 2),
    }
    prev = {"start": prev_start.isoformat(), "end": (prev_end_excl - timedelta(days=1)).isoformat(),
            "income": round(p_income, 2), "spend": round(p_spend, 2), "saved": round(p_income - p_spend, 2)}
    prev_has_data = first is not None and (prev_end_excl - timedelta(days=1)) >= first and prev_start <= (last or prev_start)
    totals["spend_change_pct"] = _pct(spend, p_spend) if prev_has_data else None
    totals["income_change_pct"] = _pct(income, p_income) if prev_has_data else None

    cur_cat = _by_category(conn, start, e_excl)
    prev_cat = _by_category(conn, prev_start, prev_end_excl)
    categories = []
    for name, amount in sorted(cur_cat.items(), key=lambda kv: -kv[1]):
        before = prev_cat.get(name, 0.0)
        categories.append({
            "name": name, "amount": round(amount, 2),
            "pct": round(amount / spend * 100, 1) if spend else 0,
            "prev_amount": round(before, 2),
            "change_pct": _pct(amount, before) if prev_has_data else None,
        })
    uncategorised = cur_cat.get("Uncategorised", 0.0)
    uncategorised_pct = round(uncategorised / spend * 100, 1) if spend else 0

    by_day = _spend_by_day(conn, start, e_excl)
    busiest = max(by_day.items(), key=lambda kv: kv[1][0]) if by_day else None

    notes = []
    if first is None:
        notes.append("There are no transactions yet. Import a bank statement first.")
    else:
        if last is not None and end > last:
            notes.append(f"Your data only goes up to {last.isoformat()}, so anything after that is missing from this report.")
        if start < first:
            notes.append(f"Your data starts on {first.isoformat()}, so earlier days are empty.")

    return {
        "ready": True,
        "period": {"start": start.isoformat(), "end": end.isoformat(), "days": days, "label": _label(start, end)},
        "data_range": {"first": first.isoformat() if first else None, "last": last.isoformat() if last else None},
        "has_data": spend > 0 or income > 0,
        "totals": totals,
        "previous": prev,
        "prev_has_data": bool(prev_has_data),
        "categories": categories,
        "merchants": _top_merchants(conn, start, e_excl),
        "biggest": _biggest(conn, start, e_excl),
        "income_sources": _income_sources(conn, start, e_excl),
        "chart": _chart(by_day, start, end),
        "busiest_day": {"date": busiest[0].isoformat(), "amount": round(busiest[1][0], 2)} if busiest else None,
        "insights": _insights(totals, prev, categories, [], uncategorised_pct, days),
        "notes": notes,
    }


# --------------------------------------------------------------- trends

def get_trends(conn, months=6):
    months = max(2, min(int(months), 24))
    first, last = _bounds(conn)
    if first is None:
        return {"ready": True, "has_data": False, "months": [], "categories": [], "summary": None, "movers": []}

    newest = date(last.year, last.month, 1)
    oldest = max(date(first.year, first.month, 1), add_months(newest, -(months - 1)))
    starts = []
    cur = oldest
    while cur <= newest:
        starts.append(cur)
        cur = add_months(cur, 1)

    rows, by_cat = [], []
    for s in starts:
        e = add_months(s, 1)
        income, spend = _total(conn, "credit", s, e), _total(conn, "debit", s, e)
        days_in_month = calendar.monthrange(s.year, s.month)[1]
        partial = (s == newest and last.day < days_in_month) or (s == oldest and first > s)
        rows.append({
            "month": s.strftime("%Y-%m"), "label": f"{calendar.month_abbr[s.month]} {s.year}",
            "income": round(income, 2), "spend": round(spend, 2), "saved": round(income - spend, 2),
            "savings_rate": round((income - spend) / income * 100, 1) if income > 0 else None,
            "partial": partial,
        })
        by_cat.append(_by_category(conn, s, e))

    totals = {}
    for cats in by_cat:
        for name, amount in cats.items():
            totals[name] = totals.get(name, 0.0) + amount
    top = [n for n, _ in sorted(totals.items(), key=lambda kv: -kv[1])[:TREND_CATEGORIES]]
    series = []
    for name in top:
        series.append({"name": name, "values": [round(c.get(name, 0.0), 2) for c in by_cat]})
    if len(totals) > len(top):
        series.append({"name": "Other", "values": [round(sum(a for n, a in c.items() if n not in top), 2) for c in by_cat]})

    full = [r for r in rows if not r["partial"]]
    summary = None
    if full:
        rated = [r for r in full if r["savings_rate"] is not None]
        summary = {
            "months_counted": len(full),
            "avg_income": round(sum(r["income"] for r in full) / len(full), 2),
            "avg_spend": round(sum(r["spend"] for r in full) / len(full), 2),
            "avg_saved": round(sum(r["saved"] for r in full) / len(full), 2),
            "best_month": max(rated, key=lambda r: r["savings_rate"])["label"] if rated else None,
            "highest_spend_month": max(full, key=lambda r: r["spend"])["label"],
            "lowest_spend_month": min(full, key=lambda r: r["spend"])["label"],
        }

    # movers: the newest full month against the average of the full months before it
    movers = []
    full_idx = [i for i, r in enumerate(rows) if not r["partial"]]
    if len(full_idx) >= 2:
        latest = full_idx[-1]
        earlier = full_idx[:-1]
        for name in totals:
            now = by_cat[latest].get(name, 0.0)
            avg = sum(by_cat[i].get(name, 0.0) for i in earlier) / len(earlier)
            if max(now, avg) >= MIN_CHANGE_AMOUNT and avg > 0 and abs(now - avg) / avg * 100 >= BIG_CHANGE_PCT:
                movers.append({"name": name, "now": round(now, 2), "average": round(avg, 2),
                               "change_pct": _pct(now, avg), "month": rows[latest]["label"]})
        movers.sort(key=lambda m: -abs(m["now"] - m["average"]))
        movers = movers[:4]

    return {"ready": True, "has_data": True, "months": rows, "categories": series, "summary": summary, "movers": movers}


# --------------------------------------------------------------- exports

def _safe(value):
    """Stop spreadsheet programs from running a cell that starts like a formula."""
    s = "" if value is None else str(value)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


def export_transactions(conn, start, end):
    rows = conn.execute(text("""
        SELECT t.transaction_date AS d, a.account_name, t.description, t.merchant, c.category_name AS category,
               t.txn_type, t.amount
        FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.category_id
        LEFT JOIN accounts a ON t.account_id = a.account_id
        WHERE t.is_split = FALSE AND t.transaction_date >= :s AND t.transaction_date < :e
        ORDER BY t.transaction_date, t.transaction_id
    """), {"s": start.isoformat(), "e": (end + timedelta(days=1)).isoformat()}).mappings().all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Date", "Account", "Description", "Merchant", "Category", "Type", "Amount"])
    for r in rows:
        w.writerow([to_date(r["d"]).isoformat(), _safe(r["account_name"]), _safe(r["description"]), _safe(r["merchant"]),
                    _safe(r["category"] or "Uncategorised"), r["txn_type"], f"{_f(r['amount']):.2f}"])
    return buf.getvalue(), len(rows)


def export_summary(conn, start, end):
    rep = get_report(conn, start, end)
    t = rep["totals"]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Report", rep["period"]["label"]])
    w.writerow(["From", rep["period"]["start"], "To", rep["period"]["end"]])
    w.writerow([])
    w.writerow(["Income", f"{t['income']:.2f}"])
    w.writerow(["Spending", f"{t['spend']:.2f}"])
    w.writerow(["Saved", f"{t['saved']:.2f}"])
    w.writerow(["Savings rate %", "" if t["savings_rate"] is None else t["savings_rate"]])
    w.writerow(["Average spend per day", f"{t['avg_per_day']:.2f}"])
    w.writerow([])
    w.writerow(["Category", "Amount", "Share %", "Previous period", "Change %"])
    for c in rep["categories"]:
        w.writerow([_safe(c["name"]), f"{c['amount']:.2f}", c["pct"], f"{c['prev_amount']:.2f}",
                    "" if c["change_pct"] is None else c["change_pct"]])
    w.writerow([])
    w.writerow(["Top merchants", "Amount", "Payments"])
    for m in rep["merchants"]:
        w.writerow([_safe(m["name"]), f"{m['amount']:.2f}", m["count"]])
    return buf.getvalue()
