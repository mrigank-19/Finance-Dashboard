"""Stage 7b/c: emergency fund tracker and the financial health score.

Everything is read from data the app already has; nothing new is asked of the user.

Health score (0-100) = four factors worth 25 points each:
    savings rate     0% of income -> 0 points, 20% or more -> 25
    debt-to-income   EMIs / income: 20% or less -> 25, 50% or more -> 0
    emergency fund   months of spending in cash: 0 -> 0, 6 or more -> 25
    budget adherence share of budgets kept (a miss costs points gradually, 150% of the limit = 0)
A factor with no data yet is left out and the rest are rescaled to 100, so a new user isn't
punished for what the app can't see. Until there is one full month of data there is no score. Income and spending are averaged over the last 3 full months.
"""
import calendar
from datetime import date

from sqlalchemy import text

from dashboard import _total, get_accounts_and_net_worth
from recurring import add_months, get_reference_date, to_date

FLOW_MONTHS = 3            # full months averaged for income and spending
FACTOR_MAX = 25.0
SAVINGS_FULL_PCT = 20.0    # saving this share of income earns full marks
DTI_FULL_PCT = 20.0        # EMIs at or under this share of income earn full marks
DTI_ZERO_PCT = 50.0        # EMIs at or above this share earn nothing
FUND_MIN_MONTHS = 3        # the usual minimum cushion
FUND_FULL_MONTHS = 6       # fully funded
OVER_ZERO = 1.5            # a budget at 150% of its limit scores 0
BANDS = ((80, "Strong"), (60, "Good"), (40, "Fair"), (0, "Needs work"))


def _f(value):
    return float(value or 0)


def _band(score):
    return next(label for floor, label in BANDS if score >= floor)


def _inr(n):
    return f"₹{abs(n):,.0f}"


# ------------------------------------------------------------- money flow

def monthly_flow(conn, months=FLOW_MONTHS):
    """Average monthly income and spending over the last full months that have any data."""
    ref = get_reference_date(conn)
    this_month = date(ref.year, ref.month, 1)
    income = spent = 0.0
    used = []
    for back in range(1, months + 1):
        start = add_months(this_month, -back)
        end = add_months(start, 1)
        i, s = _total(conn, "credit", start, end), _total(conn, "debit", start, end)
        if i == 0 and s == 0:
            continue
        income += i
        spent += s
        used.append(start)
    if not used:
        return {"months": [], "avg_income": None, "avg_spend": None}
    n = len(used)
    return {"months": sorted(used), "avg_income": income / n, "avg_spend": spent / n}


# ---------------------------------------------------------- emergency fund

def emergency_fund(conn, flow=None, accounts=None):
    flow = flow or monthly_flow(conn)
    if accounts is None:
        accounts, _ = get_accounts_and_net_worth(conn)
    cash_accounts = [a for a in accounts if a["kind"] == "cash"]
    liquid = sum(a["balance"] for a in cash_accounts)
    fd = sum(a["balance"] for a in cash_accounts if a["account_type"] == "fd")
    spend = flow["avg_spend"]

    out = {
        "liquid": round(liquid, 2),
        "of_which_fd": round(fd, 2),
        "avg_spend": round(spend) if spend is not None else None,
        "months_used": len(flow["months"]),
        "min_months": FUND_MIN_MONTHS,
        "full_months": FUND_FULL_MONTHS,
        "balance_missing": any(not a["balance_known"] for a in cash_accounts),
    }
    if not spend or spend <= 0:
        return {**out, "months_covered": None, "status": None, "label": None, "progress_pct": 0.0,
                "shortfall_min": None, "shortfall_full": None, "months_to_min": None}

    months = liquid / spend
    surplus = (flow["avg_income"] or 0) - spend
    shortfall_min = max(0.0, FUND_MIN_MONTHS * spend - liquid)
    shortfall_full = max(0.0, FUND_FULL_MONTHS * spend - liquid)
    if months < FUND_MIN_MONTHS:
        status = "low" if months < 1 else "below"
        label = f"{months:.1f} months covered, below the {FUND_MIN_MONTHS}-month minimum"
    elif months < FUND_FULL_MONTHS:
        status = "building"
        label = f"{months:.1f} months covered, past the minimum and building toward {FUND_FULL_MONTHS}"
    else:
        status = "funded"
        label = f"{months:.1f} months covered, fully funded"
    to_min = None
    if shortfall_min > 0 and surplus > 0:
        to_min = int(-(-shortfall_min // surplus))
    return {**out, "months_covered": round(months, 1), "months_exact": months, "status": status, "label": label,
            "progress_pct": round(min(100.0, months / FUND_FULL_MONTHS * 100), 1),
            "shortfall_min": round(shortfall_min), "shortfall_full": round(shortfall_full),
            "months_to_min": to_min}


# -------------------------------------------------------------- the factors

def _budget_factor(conn, months):
    """Share of budgets kept over the given months, or None when no budgets applied."""
    try:
        from budgets import _SpendCache, _load_rules, _month_budgets
        rules = _load_rules(conn)
        cache = _SpendCache(conn)
        scores, misses = [], 0
        for m in months:
            for b in _month_budgets(rules, m, cache).values():
                if b["limit"] <= 0:
                    continue
                ratio = b["spent"] / b["limit"]
                scores.append(1.0 if ratio <= 1 else max(0.0, 1 - (ratio - 1) / (OVER_ZERO - 1)))
                misses += ratio > 1
        return (sum(scores) / len(scores), len(scores), misses) if scores else None
    except Exception:
        return None


def _total_emi(conn):
    try:
        from loans import get_loans
        data = get_loans(conn)
        return data["totals"]["monthly_emi"] if data["ready"] else 0.0
    except Exception:
        return 0.0


def _factor(key, label, points, value, detail, tip):
    return {"key": key, "label": label, "max": FACTOR_MAX,
            "points": None if points is None else round(points, 1),
            "value": value, "detail": detail, "tip": tip, "available": points is not None}


def compute_health(conn):
    flow = monthly_flow(conn)
    accounts, nw = get_accounts_and_net_worth(conn)
    fund = emergency_fund(conn, flow, accounts)
    income, spend = flow["avg_income"], flow["avg_spend"]
    factors = []

    # 1. savings rate
    if income and income > 0:
        rate = (income - spend) / income * 100
        pts = FACTOR_MAX * max(0.0, min(1.0, rate / SAVINGS_FULL_PCT))
        gap = SAVINGS_FULL_PCT / 100 * income - (income - spend)
        tip = (f"Saving {max(rate, 0):.0f}% of income. About {_inr(gap)} more a month gets to {SAVINGS_FULL_PCT:.0f}%, "
               f"which earns full marks." if rate < SAVINGS_FULL_PCT else None)
        detail = (f"You keep {rate:.0f}% of what comes in ({_inr(income - spend)} a month on average)." if rate >= 0
                  else f"You spend about {_inr(income - spend)} a month more than you earn.")
        factors.append(_factor("savings", "Savings rate", pts, f"{rate:.0f}%", detail, tip))
    else:
        factors.append(_factor("savings", "Savings rate", None, None, "Needs a few months of income and spending data.", None))

    # 2. debt to income
    emi = _total_emi(conn)
    if emi <= 0:
        factors.append(_factor("dti", "Debt-to-income", FACTOR_MAX, "0%", "No loan EMIs tracked.", None))
    elif income and income > 0:
        dti = emi / income * 100
        pts = FACTOR_MAX * max(0.0, min(1.0, (DTI_ZERO_PCT - dti) / (DTI_ZERO_PCT - DTI_FULL_PCT)))
        tip = (f"EMIs take {dti:.0f}% of income. Under {DTI_FULL_PCT:.0f}% earns full marks; "
               f"paying a loan off sooner is the fastest way there." if dti > DTI_FULL_PCT else None)
        factors.append(_factor("dti", "Debt-to-income", pts, f"{dti:.0f}%",
                               f"{_inr(emi)} of EMIs against {_inr(income)} income a month.", tip))
    else:
        factors.append(_factor("dti", "Debt-to-income", None, None, "Needs income data to compare your EMIs with.", None))

    # 3. emergency fund
    if fund["months_covered"] is not None:
        pts = FACTOR_MAX * min(1.0, fund["months_exact"] / FUND_FULL_MONTHS)
        tip = (f"{fund['months_covered']:.1f} months of spending in cash. {_inr(fund['shortfall_full'])} more reaches "
               f"{FUND_FULL_MONTHS} months." if fund["months_covered"] < FUND_FULL_MONTHS else None)
        factors.append(_factor("fund", "Emergency fund", pts, f"{fund['months_covered']:.1f} mo",
                               fund["label"] + ".", tip))
    else:
        factors.append(_factor("fund", "Emergency fund", None, None, "Needs a few months of spending data.", None))

    # 4. budget adherence
    budget = _budget_factor(conn, flow["months"])
    if budget:
        share, cells, misses = budget
        pts = FACTOR_MAX * share
        kept = cells - misses
        tip = f"Went over in {misses} of {cells} budget-months. Staying inside every limit earns full marks." if misses else None
        factors.append(_factor("budget", "Budget adherence", pts, f"{kept}/{cells}",
                               f"Stayed within {kept} of {cells} category budgets over the last {len(flow['months'])} months.", tip))
    else:
        factors.append(_factor("budget", "Budget adherence", None, None,
                               "Set a few budgets and this fills in after a full month.", None))

    live = [f for f in factors if f["available"]]
    score = None
    if live and flow["months"]:      # needs at least one full month of data, else "no loans" alone would read 100
        score = round(sum(f["points"] for f in live) / (FACTOR_MAX * len(live)) * 100)

    weakest = max((f for f in live if f["tip"]), key=lambda f: f["max"] - f["points"], default=None)
    return {
        "score": score,
        "band": _band(score) if score is not None else None,
        "factors": factors,
        "factors_used": len(live),
        "focus": {"key": weakest["key"], "label": weakest["label"], "tip": weakest["tip"]} if weakest else None,
        "flow": {"months": len(flow["months"]),
                 "avg_income": round(income) if income is not None else None,
                 "avg_spend": round(spend) if spend is not None else None},
        "emergency_fund": fund,
    }


# ------------------------------------------------------------------ history

def _this_month():
    t = date.today()
    return date(t.year, t.month, 1)


def record_health(conn, data=None):
    """Save this month's score (one row per month, latest value wins)."""
    data = data or compute_health(conn)
    if data["score"] is None:
        return
    pts = {f["key"]: f["points"] for f in data["factors"]}
    params = {"m": _this_month().isoformat(), "score": data["score"], "s": pts.get("savings"),
              "d": pts.get("dti"), "f": pts.get("fund"), "b": pts.get("budget")}
    exists = conn.execute(text("SELECT COUNT(*) FROM health_history WHERE snapshot_month = :m"), params).scalar()
    sql = ("UPDATE health_history SET score = :score, savings_pts = :s, dti_pts = :d, fund_pts = :f, budget_pts = :b "
           "WHERE snapshot_month = :m") if exists else (
           "INSERT INTO health_history (snapshot_month, score, savings_pts, dti_pts, fund_pts, budget_pts) "
           "VALUES (:m, :score, :s, :d, :f, :b)")
    conn.execute(text(sql), params)
    conn.commit()


def _history(conn):
    try:
        rows = conn.execute(text("SELECT snapshot_month, score FROM health_history ORDER BY snapshot_month")).mappings().all()
    except Exception:
        return None
    out = []
    for r in rows:
        m = to_date(r["snapshot_month"])
        out.append({"month": m.strftime("%Y-%m"), "label": f"{calendar.month_abbr[m.month]} {m.year}",
                    "score": int(r["score"])})
    return out


def get_health(conn, record=False):
    data = compute_health(conn)
    ready = True
    if record:
        try:
            record_health(conn, data)
        except Exception as exc:
            print("health history skipped:", exc)
            ready = False
    history = _history(conn)
    if history is None:
        ready, history = False, []
    prev = [h for h in history if h["month"] != _this_month().strftime("%Y-%m")]
    change = None
    if data["score"] is not None and prev:
        change = {"since": prev[-1]["label"], "points": data["score"] - prev[-1]["score"]}
    return {**data, "history": history, "history_ready": ready, "change": change}


def dashboard_summary(conn):
    """Small version for the Overview hero (does not write anything)."""
    data = compute_health(conn)
    if data["score"] is None:
        return None
    return {"score": data["score"], "band": data["band"], "factors_used": data["factors_used"],
            "factors": [{"key": f["key"], "label": f["label"], "points": f["points"], "max": f["max"]}
                        for f in data["factors"]],
            "focus": data["focus"],
            "fund_months": data["emergency_fund"]["months_covered"]}
