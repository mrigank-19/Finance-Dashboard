"""Stage 11: FIRE calculator and what-if simulator.

FIRE = financial independence: a pot big enough that its returns pay your living costs.

    FIRE number     = yearly expenses / withdrawal rate        (in today's rupees)
    real return     = (1 + return) / (1 + inflation) - 1
    each month      pot = pot * (1 + monthly real return) + monthly saving
    years to FIRE   = months until the pot reaches the FIRE number

Everything is worked in today's rupees. Saving is assumed to rise with inflation (so it stays the
same in real terms) and expenses rise with inflation too. Tax, market crashes and changing
lifestyles are ignored, so this is a planning estimate and not a promise.

Defaults come from the app's own data: expenses and saving are the average of the last 3 full months
(same rules as everywhere: Transfer excluded, split parents left out), the pot is net worth.
Every default can be overridden, which is what the sliders on the page do.

The what-if part answers "what if I cut Food by 20% and earn 5,000 more a month?": cuts lower the
expenses (so the FIRE number falls) and raise the saving at the same time.
"""
from datetime import date

from recurring import add_months, get_reference_date

DEFAULT_RETURN = 10.0       # % a year before inflation (equity-leaning)
DEFAULT_INFLATION = 6.0     # % a year
DEFAULT_SWR = 3.5           # % of the pot you can live on each year
HISTORY_MONTHS = 3
MAX_MONTHS = 1200           # stop after 100 years: "not within your lifetime"
CHART_MAX_YEARS = 50
CHART_EXTRA_YEARS = 3       # keep drawing a little past the FIRE date
TIERS = (("lean", "Lean", 0.7), ("regular", "Regular", 1.0), ("fat", "Fat", 1.5))
SAVING_STEPS = (0, 5000, 10000, 20000)
RETURN_STEPS = (-2.0, 0.0, 2.0)


def _f(value):
    return float(value) if value is not None else 0.0


# ---------------------------------------------------------------- maths

def real_rate(return_pct, inflation_pct):
    return (1 + return_pct / 100) / (1 + inflation_pct / 100) - 1


def monthly_rate(annual):
    return (1 + annual) ** (1 / 12) - 1


def fire_number(monthly_expense, swr_pct):
    return monthly_expense * 12 / (swr_pct / 100)


def months_to_target(corpus, saving, target, annual_real):
    """Months until the pot reaches the target. 0 if it already has, None if it never does."""
    if corpus >= target:
        return 0
    rm = monthly_rate(annual_real)
    if saving <= 0 and (corpus <= 0 or rm <= 0):
        return None
    pot = corpus
    for month in range(1, MAX_MONTHS + 1):
        pot = pot * (1 + rm) + saving
        if pot >= target:
            return month
    return None


def project(corpus, saving, annual_real, years):
    """The pot at the end of each year, starting with today (so years + 1 values)."""
    rm = monthly_rate(annual_real)
    pot, out = corpus, [corpus]
    for _ in range(years):
        for _ in range(12):
            pot = pot * (1 + rm) + saving
        out.append(pot)
    return out


# ---------------------------------------------------------------- data

def _history(conn):
    """Average income, spending and per-category spending over the last full months that have data."""
    from dashboard import _total, _by_category
    ref = get_reference_date(conn)
    this_month = date(ref.year, ref.month, 1)
    income = spent = 0.0
    cats = {}
    used = 0
    for back in range(1, HISTORY_MONTHS + 1):
        start = add_months(this_month, -back)
        end = add_months(start, 1)
        i, s = _total(conn, "credit", start, end), _total(conn, "debit", start, end)
        if i == 0 and s == 0:
            continue
        income += i
        spent += s
        used += 1
        for name, amount in _by_category(conn, start, end).items():
            cats[name] = cats.get(name, 0.0) + amount
    if used == 0:
        return {"months": 0, "avg_income": None, "avg_spend": None, "avg_saving": None, "categories": []}
    cat_list = sorted(({"name": n, "avg": round(v / used, 2)} for n, v in cats.items()),
                      key=lambda c: c["avg"], reverse=True)
    return {"months": used, "avg_income": round(income / used, 2), "avg_spend": round(spent / used, 2),
            "avg_saving": round((income - spent) / used, 2), "categories": cat_list}


def _net_worth(conn):
    from dashboard import get_accounts_and_net_worth
    _, nw = get_accounts_and_net_worth(conn)
    return _f(nw["total"])


# ---------------------------------------------------------------- inputs

def _num(name, value, lo, hi, label):
    if value is None:
        return None
    try:
        v = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{label} must be a number.")
    if v != v or not (lo <= v <= hi):
        raise ValueError(f"{label} must be between {lo:g} and {hi:g}.")
    return v


def parse_cuts(raw, known):
    """'Food:20,Shopping:50' -> {'Food': 20.0, 'Shopping': 50.0}. Unknown names and bad percentages are errors."""
    cuts = {}
    if not raw:
        return cuts
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        if ":" not in part:
            raise ValueError(f"Could not read '{part}'. Use the form Food:20.")
        name, pct = part.rsplit(":", 1)
        name = name.strip()
        try:
            pct = float(pct)
        except ValueError:
            raise ValueError(f"'{pct}' is not a percentage.")
        if not (0 <= pct <= 100):
            raise ValueError("A cut must be between 0 and 100 percent.")
        if name not in known:
            raise ValueError(f"No spending category called '{name}' in your last months.")
        if pct > 0:
            cuts[name] = pct
    return cuts


# ---------------------------------------------------------------- main

def _age_at(age, months):
    return None if age is None or months is None else round(age + months / 12, 1)


def _when(today, months):
    return None if months is None else add_months(today, months).isoformat()


def get_fire(conn, monthly_expense=None, corpus=None, monthly_saving=None, return_pct=None,
             inflation_pct=None, swr_pct=None, age=None, cuts=None, extra_income=None, today=None):
    """Everything the FIRE page needs. Raises ValueError for inputs that make no sense."""
    expense_in = _num("monthly_expense", monthly_expense, 1, 1e8, "Monthly expenses")
    corpus_in = _num("corpus", corpus, -1e10, 1e12, "Saved so far")
    saving_in = _num("monthly_saving", monthly_saving, 0, 1e8, "Monthly saving")
    ret = _num("return_pct", return_pct, 0, 30, "Expected return")
    infl = _num("inflation_pct", inflation_pct, 0, 20, "Inflation")
    swr = _num("swr_pct", swr_pct, 1, 10, "Withdrawal rate")
    age_in = _num("age", age, 10, 100, "Age")
    extra = _num("extra_income", extra_income, 0, 1e8, "Extra income") or 0.0

    today = today or date.today()
    hist = _history(conn)
    if hist["months"] == 0 and expense_in is None:
        return {"ready": False, "message": "Import at least one full month of transactions first, or type your monthly expenses in.",
                "history": hist}

    default_expense = hist["avg_spend"] if hist["avg_spend"] else None
    default_saving = max(0.0, hist["avg_saving"]) if hist["avg_saving"] is not None else 0.0
    defaults = {
        "monthly_expense": round(default_expense) if default_expense else None,
        "corpus": round(_net_worth(conn)),
        "monthly_saving": round(default_saving),
        "return_pct": DEFAULT_RETURN, "inflation_pct": DEFAULT_INFLATION, "swr_pct": DEFAULT_SWR,
        "age": None,
    }
    inputs = {
        "monthly_expense": expense_in if expense_in is not None else defaults["monthly_expense"],
        "corpus": corpus_in if corpus_in is not None else defaults["corpus"],
        "monthly_saving": saving_in if saving_in is not None else defaults["monthly_saving"],
        "return_pct": ret if ret is not None else DEFAULT_RETURN,
        "inflation_pct": infl if infl is not None else DEFAULT_INFLATION,
        "swr_pct": swr if swr is not None else DEFAULT_SWR,
        "age": age_in,
    }
    if not inputs["monthly_expense"]:
        return {"ready": False, "message": "Your recorded spending is zero, so there is nothing to plan around. Type your monthly expenses in.",
                "history": hist}

    E, C, S = inputs["monthly_expense"], inputs["corpus"], inputs["monthly_saving"]
    R, I, W = inputs["return_pct"], inputs["inflation_pct"], inputs["swr_pct"]
    real = real_rate(R, I)

    known = {c["name"] for c in hist["categories"]}
    cut_map = parse_cuts(cuts, known)

    target = fire_number(E, W)
    months = months_to_target(C, S, target, real)
    status = "reached" if months == 0 else "on_the_way" if months is not None else "never"
    plan = {
        "fire_number": round(target, 2),
        "progress_pct": round(max(0.0, min(100.0, C / target * 100)), 1) if target > 0 else 100.0,
        "passive_income_now": round(max(0.0, C) * W / 100 / 12, 2),
        "months": months, "status": status,
        "date": _when(today, months), "age_at_fire": _age_at(age_in, months),
        "future_fire_number": round(target * (1 + I / 100) ** (months / 12), 2) if months is not None else None,
        "saving_rate_of_income": round(S / hist["avg_income"] * 100, 1) if hist["avg_income"] else None,
    }

    tiers = []
    for key, label, factor in TIERS:
        t_exp = E * factor
        t_target = fire_number(t_exp, W)
        m = months_to_target(C, S, t_target, real)
        tiers.append({"key": key, "label": label, "monthly_expense": round(t_exp, 2), "fire_number": round(t_target, 2),
                      "months": m, "date": _when(today, m), "age_at_fire": _age_at(age_in, m)})

    sens = {
        "savings": [{"extra": step, "monthly_saving": round(S + step, 2),
                     "months": months_to_target(C, S + step, target, real)} for step in SAVING_STEPS],
        "returns": [{"return_pct": round(max(0.0, R + d), 1),
                     "months": months_to_target(C, S, target, real_rate(max(0.0, R + d), I))} for d in RETURN_STEPS],
    }

    scenario = None
    if cut_map or extra > 0:
        saved_by_cuts = 0.0
        cut_rows = []
        for c in hist["categories"]:
            if c["name"] in cut_map:
                s = c["avg"] * cut_map[c["name"]] / 100
                saved_by_cuts += s
                cut_rows.append({"name": c["name"], "pct": cut_map[c["name"]], "avg": c["avg"], "saves": round(s, 2)})
        E2 = max(0.0, E - saved_by_cuts)
        S2 = S + saved_by_cuts + extra
        target2 = fire_number(E2, W)
        months2 = months_to_target(C, S2, target2, real)
        earlier = None if months is None or months2 is None else months - months2
        scenario = {
            "cuts": cut_rows, "extra_income": extra,
            "monthly_expense": round(E2, 2), "monthly_saving": round(S2, 2),
            "extra_saving": round(saved_by_cuts + extra, 2),
            "fire_number": round(target2, 2), "months": months2,
            "date": _when(today, months2), "age_at_fire": _age_at(age_in, months2),
            "months_earlier": earlier,
            "reaches_when_never": months is None and months2 is not None,
            "corpus_10y": round(project(C, S2, real, 10)[-1], 2),
        }
        plan["corpus_10y"] = round(project(C, S, real, 10)[-1], 2)

    # chart: the pot in today's rupees, year by year
    horizon = [m for m in (months, scenario["months"] if scenario else None) if m is not None]
    years = min(CHART_MAX_YEARS, (max(horizon) + 11) // 12 + CHART_EXTRA_YEARS) if horizon else 40
    years = max(years, 5)
    base_line = project(C, S, real, years)
    scen_line = project(C, scenario["monthly_saving"], real, years) if scenario else None
    chart = {"target": round(target, 2), "scenario_target": scenario["fire_number"] if scenario else None,
             "points": [{"year": y, "corpus": round(base_line[y], 2),
                         **({"scenario": round(scen_line[y], 2)} if scen_line else {})} for y in range(years + 1)]}

    notes = []
    if hist["months"] and hist["avg_saving"] is not None and hist["avg_saving"] < 0 and saving_in is None:
        notes.append("You spent more than you earned over the last few months, so monthly saving starts at zero. Type a saving amount to see a plan.")
    if hist["months"] == 0:
        notes.append("There is no transaction history yet, so these are only the numbers you typed.")
    if hist["months"] and hist["months"] < HISTORY_MONTHS:
        notes.append(f"Only {hist['months']} full month{'s' if hist['months'] != 1 else ''} of data so far, so the averages are rough.")
    if real <= 0:
        notes.append("Your expected return is not above inflation, so the pot does not grow in real terms. Saving alone has to do the work.")
    if status == "never":
        notes.append("At these numbers you do not reach the target within 100 years. Raise the saving, cut expenses or aim for a lean plan.")
    if C < 0:
        notes.append("Your net worth is negative (debts are bigger than assets), so the pot starts below zero.")
    notes.append("Worked in today's rupees. Tax, market falls and lifestyle changes are not included. This is an estimate, not advice.")

    return {
        "ready": True, "history": {k: v for k, v in hist.items() if k != "categories"},
        "categories": hist["categories"], "defaults": defaults, "inputs": inputs,
        "real_return_pct": round(real * 100, 2), "plan": plan, "tiers": tiers, "sensitivity": sens,
        "chart": chart, "scenario": scenario, "notes": notes,
    }
