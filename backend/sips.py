"""Stage 12: SIP tracker.

A SIP is a monthly investment into a fund. You tell the app about each one (fund, amount, day of
the month). If you also give a piece of text that appears in the bank description of its payment
(for example "ICCL" or "Groww"), the app can check each month's payment against your bank
statements, count your streak of months paid, and add up what has really gone in.
Without that text it can only go by the calendar, and says so.
"""
import calendar
import re
from datetime import date

from sqlalchemy import text

from dashboard import _f, holding_value, holdings_rows
from recurring import add_months, detect_recurring, get_reference_date, to_date
from settings import table_exists

NAME_MAX = 60
PLATFORM_MAX = 40
MATCH_MIN, MATCH_MAX = 3, 40
GRACE_DAYS = 3             # a payment due a day or two ago isn't "missed" yet
AMOUNT_TOLERANCE = 0.05    # a payment counts if it is within 5% (or Rs 5) of the SIP amount

# words that make a recurring debit look like an investment
INVEST_WORDS = ["sip", "mutual fund", "bsestar", "bse star", "iccl", "indian clearing", "ppfas", "groww", "zerodha",
                "coin", "kuvera", "etmoney", "paytm money", "smallcase", "mf"]
_INVEST_RE = re.compile(r"(?<![a-z0-9])(" + "|".join(re.escape(w) for w in INVEST_WORDS) + r")(?![a-z0-9])")


def _day_in(year, month, day):
    return date(year, month, min(day, calendar.monthrange(year, month)[1]))


def _amount_ok(paid, expected):
    return abs(paid - expected) <= max(5.0, AMOUNT_TOLERANCE * expected)


def _validate(body):
    name = re.sub(r"\s+", " ", body.get("fund_name") or "").strip()
    if not name:
        return "Give the fund a name.", None
    if len(name) > NAME_MAX:
        return f"Keep the fund name to {NAME_MAX} characters or fewer.", None
    platform = re.sub(r"\s+", " ", body.get("platform") or "").strip() or None
    if platform and len(platform) > PLATFORM_MAX:
        return f"Keep the platform to {PLATFORM_MAX} characters or fewer.", None
    amount = body.get("amount")
    if amount is None or not 0 < float(amount) <= 1e8:
        return "The monthly amount must be more than 0.", None
    day = body.get("day_of_month")
    if day is None or not 1 <= int(day) <= 31:
        return "Pick a day of the month between 1 and 31.", None
    try:
        start = to_date(body.get("start_date"))
    except (ValueError, TypeError):
        return "Start date should look like 2025-04-05.", None
    match = re.sub(r"\s+", " ", body.get("match_text") or "").strip() or None
    if match and not MATCH_MIN <= len(match) <= MATCH_MAX:
        return f"The bank text should be {MATCH_MIN} to {MATCH_MAX} characters.", None
    return None, {"fund_name": name, "platform": platform, "amount": round(float(amount), 2), "day_of_month": int(day),
                  "start_date": start.isoformat(), "match_text": match, "active": bool(body.get("active", True))}


def _rows(conn):
    return [dict(r) for r in conn.execute(text(
        "SELECT sip_id, fund_name, platform, amount, day_of_month, start_date, match_text, active FROM sips ORDER BY sip_id")).mappings()]


def _month_list(start, ref):
    """First day of every month from start's month to ref's month."""
    out, m = [], date(start.year, start.month, 1)
    last = date(ref.year, ref.month, 1)
    while m <= last:
        out.append(m)
        m = add_months(m, 1)
    return out


def _evaluate(sip, ref, debits, funds):
    start = to_date(sip["start_date"])
    amount, day = _f(sip["amount"]), int(sip["day_of_month"])
    text_ = (sip["match_text"] or "").lower()
    verified = bool(text_)
    months = _month_list(start, ref)

    paid_months, paid_total, history = set(), 0.0, []
    if verified:
        for d, amt, desc in debits:
            if text_ in desc and _amount_ok(amt, amount) and d >= date(start.year, start.month, 1):
                key = (d.year, d.month)
                paid_months.add(key)
                paid_total += amt

    due_months = []
    for m in months:
        due = _day_in(m.year, m.month, day)
        if due >= start and due <= ref:
            due_months.append((m, due))
    this = date(ref.year, ref.month, 1)
    due_this = _day_in(ref.year, ref.month, day)
    this_key = (ref.year, ref.month)

    if due_this < start:
        status = "not_started"
    elif verified and this_key in paid_months:
        status = "paid"
    elif due_this > ref:
        status = "upcoming"
    elif not verified:
        status = "on_schedule"
    elif (ref - due_this).days <= GRACE_DAYS:
        status = "due"
    else:
        status = "missed"

    streak = None
    if verified:
        streak = 0
        cursor = this
        if status in ("upcoming", "due", "not_started"):
            cursor = add_months(this, -1)
        while cursor >= date(start.year, start.month, 1):
            due = _day_in(cursor.year, cursor.month, day)
            if due < start:
                break
            if (cursor.year, cursor.month) in paid_months:
                streak += 1
                cursor = add_months(cursor, -1)
            else:
                break

    n_due = len(due_months)
    invested = paid_total if verified else amount * n_due
    missed = [m.strftime("%Y-%m") for m, _ in due_months
              if verified and (m.year, m.month) not in paid_months and (m != this or status == "missed")]

    next_due = None
    for k in range(0, 3):
        m = add_months(this, k)
        d = _day_in(m.year, m.month, day)
        if d >= start and (d > ref or (k == 0 and status == "due")):
            next_due = d
            break
    if next_due is None:
        next_due = ref

    holding = None
    key = sip["fund_name"].strip().lower()
    for h in funds:
        if h["instrument_name"].strip().lower() == key:
            value, cost = holding_value(h)
            holding = {"platform": h["platform"], "value": round(value, 2), "cost": round(cost, 2),
                       "pl_pct": round((value - cost) / cost * 100, 1) if cost > 0 else None}
            break

    return {
        "sip_id": sip["sip_id"], "fund_name": sip["fund_name"], "platform": sip["platform"], "amount": round(amount, 2),
        "day_of_month": day, "start_date": start.isoformat(), "match_text": sip["match_text"], "active": bool(sip["active"]),
        "verified": verified, "status": status if sip["active"] else "stopped", "streak": streak,
        "installments": n_due, "paid_count": len(paid_months) if verified else None,
        "invested": round(invested, 2), "invested_estimated": not verified,
        "missed_months": missed[-6:], "next_due": next_due.isoformat() if sip["active"] else None,
        "days_to_next": (next_due - ref).days if sip["active"] else None, "holding": holding,
    }


def _suggestions(conn, tracked, ref):
    """Monthly debits that look like an investment and aren't tracked yet."""
    rows = conn.execute(text("""
        SELECT transaction_id, account_id, amount, transaction_date, description FROM transactions
        WHERE txn_type = 'debit' AND is_split = FALSE AND description IS NOT NULL
    """)).mappings().all()
    series_rows = []
    for r in rows:
        m = _INVEST_RE.search((r["description"] or "").lower())
        if m:
            series_rows.append({"transaction_id": r["transaction_id"], "account_id": 0, "merchant": f"{m.group(1)}|{round(_f(r['amount']))}",
                                "txn_type": "debit", "amount": _f(r["amount"]), "transaction_date": r["transaction_date"]})
    found = []
    for s in detect_recurring(series_rows, ref):
        if s["frequency"] != "monthly" or s["status"] != "active":
            continue
        word = s["merchant"].split("|")[0]
        if any((t["match_text"] or "").lower() == word and _amount_ok(s["amount"], _f(t["amount"])) for t in tracked):
            continue
        last = to_date(s["last_date"])
        found.append({"match_text": word.upper() if len(word) <= 4 else word.title(), "amount": s["amount"], "day_of_month": last.day,
                      "start_date": s["first_date"], "occurrences": s["occurrences"]})
    found.sort(key=lambda f: -f["amount"])
    return found


def get_sips(conn):
    if not table_exists(conn, "sips"):
        return {"ready": False, "sips": [], "suggestions": [], "summary": None, "fund_names": []}
    ref = get_reference_date(conn)
    sips = _rows(conn)
    texts = [(s["match_text"] or "").lower() for s in sips if s["match_text"]]
    debits = []
    if texts:
        earliest = min(to_date(s["start_date"]) for s in sips)
        for r in conn.execute(text("SELECT transaction_date, amount, description FROM transactions "
                                   "WHERE txn_type = 'debit' AND is_split = FALSE AND transaction_date >= :d"),
                              {"d": date(earliest.year, earliest.month, 1).isoformat()}).mappings():
            desc = (r["description"] or "").lower()
            if any(t in desc for t in texts):
                debits.append((to_date(r["transaction_date"]), _f(r["amount"]), desc))
    holdings = holdings_rows(conn)
    funds = [h for h in holdings if h["instrument_type"] == "mf"]
    items = [_evaluate(s, ref, debits, funds) for s in sips]
    active = [i for i in items if i["active"]]
    verified = [i for i in active if i["verified"]]
    summary = {
        "active": len(active), "stopped": len(items) - len(active),
        "monthly": round(sum(i["amount"] for i in active), 2),
        "yearly": round(sum(i["amount"] for i in active) * 12, 2),
        "paid_this_month": sum(1 for i in verified if i["status"] == "paid"),
        "verified": len(verified),
        "missed": sum(1 for i in verified if i["status"] == "missed"),
        "best_streak": max([i["streak"] for i in verified] or [0]),
        "as_of": ref.isoformat(),
    } if items else None
    items.sort(key=lambda i: (not i["active"], i["days_to_next"] if i["days_to_next"] is not None else 999, i["fund_name"]))
    suggestions = _suggestions(conn, sips, ref)
    names = sorted({h["instrument_name"] for h in funds})
    return {"ready": True, "sips": items, "suggestions": suggestions, "summary": summary, "fund_names": names}


def _not_ready():
    return {"status": "error", "message": "Run backend/db/migration_stage12.sql in MySQL first, then try again."}


def add_sip(conn, body):
    problem, clean = _validate(body)
    if problem:
        return {"status": "error", "message": problem}
    if not table_exists(conn, "sips"):
        return _not_ready()
    clash = conn.execute(text("SELECT 1 FROM sips WHERE LOWER(fund_name) = LOWER(:n) AND day_of_month = :d AND amount = :a"),
                         {"n": clean["fund_name"], "d": clean["day_of_month"], "a": clean["amount"]}).first()
    if clash:
        return {"status": "error", "message": "You already track this SIP."}
    conn.execute(text("""INSERT INTO sips (fund_name, platform, amount, day_of_month, start_date, match_text, active)
                         VALUES (:fund_name, :platform, :amount, :day_of_month, :start_date, :match_text, :active)"""), clean)
    conn.commit()
    return {"status": "success", "message": f"Tracking {clean['fund_name']}."}


def update_sip(conn, sip_id, body):
    problem, clean = _validate(body)
    if problem:
        return {"status": "error", "message": problem}
    if not table_exists(conn, "sips"):
        return _not_ready()
    if conn.execute(text("SELECT 1 FROM sips WHERE sip_id = :i"), {"i": sip_id}).first() is None:
        return {"status": "error", "message": "That SIP doesn't exist."}
    conn.execute(text("""UPDATE sips SET fund_name = :fund_name, platform = :platform, amount = :amount, day_of_month = :day_of_month,
                         start_date = :start_date, match_text = :match_text, active = :active WHERE sip_id = :id"""), {**clean, "id": sip_id})
    conn.commit()
    return {"status": "success", "message": "Saved."}


def delete_sip(conn, sip_id):
    if not table_exists(conn, "sips"):
        return _not_ready()
    conn.execute(text("DELETE FROM sips WHERE sip_id = :i"), {"i": sip_id})
    conn.commit()
    return {"status": "success", "message": "SIP removed."}
