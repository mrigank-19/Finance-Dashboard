"""Stage 6: loans / EMI tracking and the Loan Optimization Advisor.

Maths (reducing balance, the way bank loans work):
    monthly rate r = annual rate / 12 / 100
    EMI            = P * r * (1+r)^n / ((1+r)^n - 1)
    each month:      interest = balance * r;  principal = EMI - interest;  balance -= principal
Simplifications: interest is charged monthly (banks may accrue daily), and EMI number k is
assumed paid on the k-th due date, counted from the loan's first EMI date.
"""
from datetime import date

from sqlalchemy import text

from dashboard import snapshot_net_worth
from recurring import add_months, detect_recurring, get_reference_date, load_rows, to_date

MAX_MONTHS = 1200           # safety stop for the simulation (100 years)
FD_RATE = 7.0               # rough fixed deposit rate, only used for the "prepay or save?" note
SURPLUS_MONTHS = 3          # months of history used to estimate spare money
SAFE_SHARE = 0.5            # suggest using at most half of the spare money
EMI_WORDS = ("emi", "loan", "finance", "finserv", "lending", "capital", "housing", "mortgage", "nbfc")
MIN_EMI_AMOUNT = 1000


def _f(value):
    return float(value or 0)


# ------------------------------------------------------------------- maths

def calc_emi(principal, annual_rate, months):
    r = annual_rate / 1200
    if r == 0:
        return principal / months
    growth = (1 + r) ** months
    return principal * r * growth / (growth - 1)


def simulate(balance, annual_rate, emi, first_due, start_number=1):
    """Month-by-month schedule for paying `balance` off with `emi`, first payment on `first_due`.
    Returns a list of dicts; the last payment is whatever is left. [] if the EMI can never clear it."""
    r = annual_rate / 1200
    rows = []
    n = start_number
    due = first_due
    k = 0
    while balance > 0.005 and k < MAX_MONTHS:
        interest = balance * r
        if emi <= interest + 1e-9 and balance > 0.005:
            return []                       # the EMI doesn't even cover the interest
        payment = min(emi, balance + interest)
        principal = payment - interest
        if balance - principal < 1.0:       # under a rupee left: the last EMI absorbs it (banks do the same)
            principal = balance
            payment = balance + interest
        balance = max(0.0, balance - principal)
        if balance < 0.005:
            balance = 0.0
        rows.append({"n": n, "date": due, "payment": payment, "interest": interest,
                     "principal": principal, "balance": balance})
        n += 1
        k += 1
        due = add_months(first_due, k)
    return rows


# -------------------------------------------------------------- one loan

def _check(name, lender, principal, rate, months, emi, start, merchant):
    """Returns (error, cleaned dict)."""
    name = (name or "").strip()
    if not name:
        return "Give the loan a name.", None
    if len(name) > 40:
        return "The name can be at most 40 characters.", None
    if principal is None or principal <= 0:
        return "The loan amount must be more than 0.", None
    if rate is None or not 0 <= rate <= 60:
        return "Interest rate should be between 0 and 60.", None
    if not months or not 1 <= months <= 480:
        return "Tenure should be between 1 and 480 months.", None
    try:
        first = date.fromisoformat(start)
    except (TypeError, ValueError):
        return "First EMI date should look like 2026-11-05.", None
    if emi is None or emi <= 0:
        emi = round(calc_emi(principal, rate, months), 2)
    if not simulate(principal, rate, emi, first):
        return (f"That EMI can't clear the loan: the first month's interest alone is "
                f"₹{principal * rate / 1200:,.0f}."), None
    return None, {
        "loan_name": name, "lender": (lender or "").strip()[:40] or None,
        "principal": round(principal, 2), "annual_rate": round(rate, 2), "tenure_months": int(months),
        "emi": round(emi, 2), "start_date": first.isoformat(),
        "emi_merchant": (merchant or "").strip()[:100] or None,
    }


def _status(loan, today=None):
    """Everything derived from the loan's terms: schedule, paid so far, outstanding, interest."""
    today = today or date.today()
    start = to_date(loan["start_date"])
    principal, rate, emi = _f(loan["principal"]), _f(loan["annual_rate"]), _f(loan["emi"])
    schedule = simulate(principal, rate, emi, start)
    paid = [row for row in schedule if row["date"] <= today]
    outstanding = paid[-1]["balance"] if paid else principal
    remaining = schedule[len(paid):]
    total_interest = sum(r["interest"] for r in schedule)
    interest_paid = sum(r["interest"] for r in paid)
    principal_paid = principal - outstanding
    closed = outstanding <= 0.005
    return {
        "schedule": schedule, "paid": paid, "remaining": remaining,
        "outstanding": 0.0 if closed else outstanding,
        "closed": closed,
        "total_interest": total_interest,
        "interest_paid": interest_paid,
        "interest_remaining": total_interest - interest_paid,
        "principal_paid": principal_paid,
        "next_due": remaining[0]["date"] if remaining else None,
        "end_date": schedule[-1]["date"] if schedule else None,
    }


def _last_payment(conn, merchant):
    """Newest debit in the statement matching the EMI merchant name, or None."""
    if not merchant:
        return None
    try:
        row = conn.execute(text("""
            SELECT MAX(transaction_date) FROM transactions
            WHERE is_split = FALSE AND txn_type = 'debit' AND LOWER(merchant) = :m
        """), {"m": merchant.strip().lower()}).scalar()
    except Exception:
        return None
    return to_date(row).isoformat() if row else None


def _summary(conn, loan):
    st = _status(loan)
    principal = _f(loan["principal"])
    entered = int(loan["tenure_months"])
    actual = len(st["schedule"])
    return {
        "loan_id": loan["loan_id"],
        "name": loan["loan_name"],
        "lender": loan["lender"],
        "principal": round(principal, 2),
        "annual_rate": _f(loan["annual_rate"]),
        "tenure_months": entered,
        "emi": round(_f(loan["emi"]), 2),
        "start_date": to_date(loan["start_date"]).isoformat(),
        "emi_merchant": loan["emi_merchant"],
        "closed": st["closed"],
        "outstanding": round(st["outstanding"], 2),
        "paid_emis": len(st["paid"]),
        "total_emis": actual,
        "remaining_emis": len(st["remaining"]),
        "progress_pct": round(st["principal_paid"] / principal * 100, 1) if principal else 0.0,
        "principal_paid": round(st["principal_paid"], 2),
        "interest_paid": round(st["interest_paid"], 2),
        "interest_remaining": round(st["interest_remaining"], 2),
        "total_interest": round(st["total_interest"], 2),
        "next_due": st["next_due"].isoformat() if st["next_due"] else None,
        "end_date": st["end_date"].isoformat() if st["end_date"] else None,
        "tenure_note": (f"At this EMI the loan runs {actual} months, not the {entered} you entered."
                        if abs(actual - entered) > 1 else None),
        "last_payment_seen": _last_payment(conn, loan["emi_merchant"]),
    }


def _load_loans(conn):
    return conn.execute(text("SELECT * FROM loans ORDER BY loan_id")).mappings().all()


def _load_loan(conn, loan_id):
    return conn.execute(text("SELECT * FROM loans WHERE loan_id = :id"), {"id": loan_id}).mappings().first()


# --------------------------------------------------------- EMI detection

def detect_emis(conn, tracked_merchants):
    """Recurring monthly debits that look like loan EMIs and aren't tracked yet."""
    try:
        series = detect_recurring(load_rows(conn), get_reference_date(conn))
    except Exception:
        return []
    tracked = {m.strip().lower() for m in tracked_merchants if m}
    out = []
    for s in series:
        if s["txn_type"] != "debit" or s["frequency"] != "monthly" or s["status"] != "active":
            continue
        if not s["fixed_amount"] or s["amount"] < MIN_EMI_AMOUNT:
            continue
        if s["merchant"].strip().lower() in tracked:
            continue
        haystack = f"{s['merchant']} {s.get('category_name') or ''}".lower()
        named = any(w in haystack for w in EMI_WORDS)
        if not named and s["occurrences"] < 6:
            continue                       # a fixed amount alone needs a longer history to be worth a flag
        out.append({
            "merchant": s["merchant"],
            "amount": s["amount"],
            "occurrences": s["occurrences"],
            "first_date": s["first_date"],
            "last_date": s["last_date"],
            "confidence": "likely" if named else "possible",
            "reason": ("The name looks like a loan, and it repeats monthly for the same amount."
                       if named else "Same amount every month. Could be rent or a subscription too."),
        })
    out.sort(key=lambda c: (c["confidence"] != "likely", -c["amount"]))
    return out[:5]


# ----------------------------------------------------------------- pages

def total_outstanding(conn):
    """Sum of what you still owe on active loans (0 if the loans table doesn't exist yet)."""
    try:
        return round(sum(_status(l)["outstanding"] for l in _load_loans(conn)), 2)
    except Exception:
        return 0.0


def get_loans(conn):
    try:
        rows = _load_loans(conn)
    except Exception:
        return {"ready": False, "loans": [], "totals": None, "candidates": []}
    loans = [_summary(conn, r) for r in rows]
    active = [l for l in loans if not l["closed"]]
    totals = {
        "count": len(active),
        "outstanding": round(sum(l["outstanding"] for l in active), 2),
        "monthly_emi": round(sum(l["emi"] for l in active), 2),
        "interest_remaining": round(sum(l["interest_remaining"] for l in active), 2),
        "debt_free": max((l["end_date"] for l in active), default=None),
    }
    return {"ready": True, "loans": loans, "totals": totals,
            "candidates": detect_emis(conn, [l["emi_merchant"] for l in loans])}


def _year_rollup(schedule, today):
    years = {}
    for r in schedule:
        y = years.setdefault(r["date"].year, {"year": r["date"].year, "principal": 0.0, "interest": 0.0,
                                                 "balance": 0.0, "past": True})
        y["principal"] += r["principal"]
        y["interest"] += r["interest"]
        y["balance"] = r["balance"]
        if r["date"] > today:
            y["past"] = False
    return [{**y, "principal": round(y["principal"], 2), "interest": round(y["interest"], 2),
             "balance": round(y["balance"], 2)} for y in years.values()]


def get_loan_detail(conn, loan_id):
    loan = _load_loan(conn, loan_id)
    if not loan:
        return None
    today = date.today()
    st = _status(loan, today)
    return {
        "loan": _summary(conn, loan),
        "schedule": [{"n": r["n"], "date": r["date"].isoformat(), "emi": round(r["payment"], 2),
                      "principal": round(r["principal"], 2), "interest": round(r["interest"], 2),
                      "balance": round(r["balance"], 2), "paid": r["date"] <= today}
                     for r in st["schedule"]],
        "years": _year_rollup(st["schedule"], today),
    }


# ------------------------------------------------------------- optimizer

def _round_down(value, step):
    return int(value // step * step)


def _round_up(value, step):
    return int(-(-value // step) * step)


def spare_money(conn):
    """Average monthly income and spending over the last full months, and what's left."""
    from dashboard import _total
    ref = get_reference_date(conn)
    this_month = date(ref.year, ref.month, 1)
    income, spent, used = 0.0, 0.0, 0
    for back in range(1, SURPLUS_MONTHS + 1):
        start = add_months(this_month, -back)
        end = add_months(start, 1)
        i, s = _total(conn, "credit", start, end), _total(conn, "debit", start, end)
        if i == 0 and s == 0:
            continue
        income += i
        spent += s
        used += 1
    if used == 0:
        return {"months": 0, "avg_income": None, "avg_spend": None, "surplus": None, "suggested_extra": 0}
    avg_i, avg_s = income / used, spent / used
    surplus = avg_i - avg_s
    return {"months": used, "avg_income": round(avg_i), "avg_spend": round(avg_s), "surplus": round(surplus),
            "suggested_extra": max(0, _round_down(surplus * SAFE_SHARE, 500))}


def _plan(balance, rate, emi, first_due):
    sim = simulate(balance, rate, emi, first_due) if balance > 0.005 else []
    return sim, {
        "months": len(sim),
        "total_interest": round(sum(r["interest"] for r in sim), 2),
        "end_date": sim[-1]["date"].isoformat() if sim else None,
        "emi": round(emi, 2),
    }


def optimize(conn, loan_id, extra, lump):
    """Compare the loan as it is with a higher EMI and/or a one-time prepayment today."""
    loan = _load_loan(conn, loan_id)
    if not loan:
        return None
    st = _status(loan)
    if st["closed"]:
        return {"closed": True}

    emi, rate = _f(loan["emi"]), _f(loan["annual_rate"])
    balance = st["outstanding"]
    first_due = st["next_due"]
    extra = max(0.0, extra or 0.0)
    lump = min(max(0.0, lump or 0.0), balance)

    base_rows, base = _plan(balance, rate, emi, first_due)
    opt_rows, opt = _plan(balance - lump, rate, emi + extra, first_due)

    saved_interest = base["total_interest"] - opt["total_interest"]
    saved_months = base["months"] - opt["months"]

    spare = spare_money(conn)
    suggested = spare["suggested_extra"]
    max_extra = _round_up(max(suggested * 2, emi * 0.5, 5000), 1000)
    max_lump = _round_down(balance, 1000) or int(balance)

    # how the saving grows with the extra EMI (for the sensitivity table)
    steps = 6
    sensitivity = []
    for i in range(steps + 1):
        x = round(max_extra * i / steps)
        _, p = _plan(balance - lump, rate, emi + x, first_due)
        sensitivity.append({"extra": x, "months": p["months"],
                            "months_saved": base["months"] - p["months"],
                            "interest_saved": round(base["total_interest"] - p["total_interest"], 2)})

    curve = [{"date": first_due.isoformat(), "current": round(balance, 2), "optimized": round(balance - lump, 2)}]
    for i, row in enumerate(base_rows):
        o = opt_rows[i]["balance"] if i < len(opt_rows) else 0.0
        curve.append({"date": row["date"].isoformat(), "current": round(row["balance"], 2), "optimized": round(o, 2)})

    notes = []
    if rate > FD_RATE:
        notes.append(f"This loan costs {rate:g}% a year. A fixed deposit pays roughly {FD_RATE:g}%, "
                     f"so spare cash saves more against the loan than in an FD (before tax on the FD interest).")
    elif rate > 0:
        notes.append(f"At {rate:g}% this loan is cheaper than a typical FD rate (about {FD_RATE:g}%), "
                     f"so prepaying saves little. Keep the cash if you might need it.")
    notes.append("Check your loan agreement for prepayment charges. Most floating-rate loans have none.")
    if spare["surplus"] is not None and spare["surplus"] <= 0:
        notes.append("Your spending was at or above your income in recent months, so there is no spare money to use here.")
    if extra > 0 and spare["surplus"] is not None and extra > spare["surplus"] > 0:
        notes.append(f"An extra ₹{extra:,.0f} a month is more than your recent spare money (about ₹{spare['surplus']:,.0f}).")

    return {
        "closed": False,
        "outstanding": round(balance, 2),
        "extra": round(extra, 2), "lump": round(lump, 2),
        "current": base, "optimized": opt,
        "saved": {
            "interest": round(saved_interest, 2),
            "months": saved_months,
            "pct": round(saved_interest / base["total_interest"] * 100, 1) if base["total_interest"] else 0.0,
        },
        "spare": spare,
        "suggested_extra": suggested,
        "max_extra": max_extra,
        "max_lump": max_lump,
        "sensitivity": sensitivity,
        "curve": curve,
        "notes": notes,
    }


# ------------------------------------------------------------- write ops

def create_loan(conn, **f):
    error, loan = _check(f["name"], f["lender"], f["principal"], f["annual_rate"], f["tenure_months"],
                         f["emi"], f["start_date"], f["emi_merchant"])
    if error:
        return error
    conn.execute(text("""
        INSERT INTO loans (loan_name, lender, principal, annual_rate, tenure_months, emi, start_date, emi_merchant)
        VALUES (:loan_name, :lender, :principal, :annual_rate, :tenure_months, :emi, :start_date, :emi_merchant)
    """), loan)
    conn.commit()
    snapshot_net_worth(conn)
    return None


def update_loan(conn, loan_id, **f):
    if not _load_loan(conn, loan_id):
        return "Loan not found."
    error, loan = _check(f["name"], f["lender"], f["principal"], f["annual_rate"], f["tenure_months"],
                         f["emi"], f["start_date"], f["emi_merchant"])
    if error:
        return error
    conn.execute(text("""
        UPDATE loans SET loan_name = :loan_name, lender = :lender, principal = :principal,
               annual_rate = :annual_rate, tenure_months = :tenure_months, emi = :emi,
               start_date = :start_date, emi_merchant = :emi_merchant
        WHERE loan_id = :id
    """), {**loan, "id": loan_id})
    conn.commit()
    snapshot_net_worth(conn)
    return None


def delete_loan(conn, loan_id):
    if not _load_loan(conn, loan_id):
        return "Loan not found."
    conn.execute(text("DELETE FROM loans WHERE loan_id = :id"), {"id": loan_id})
    conn.commit()
    snapshot_net_worth(conn)
    return None
