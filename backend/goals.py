"""Stage 8a: goal-based savings planning.

For each goal:
    saved            = balance of the linked account, or the amount you track by hand
    months left      = days until the target date / 30.44, rounded up
    needed per month = (target - saved) / months left
                       with an expected return r (monthly) it is
                       (target - saved*(1+r)^n) * r / ((1+r)^n - 1)
    on pace?         = is `saved` where a straight line from the start to the target would put it today
    at your pace     = the finish date if you keep saving what you have saved so far each month
"""
import math
from datetime import date

from sqlalchemy import text

from recurring import add_months, to_date

DAYS_PER_MONTH = 30.44
PACE_TOLERANCE = 0.02       # within 2% of the target of the straight line still counts as on track
MAX_RETURN = 30.0


def _f(value):
    return float(value or 0)


def _months_between(start, end):
    return (end - start).days / DAYS_PER_MONTH


def _need(saved, target, months, annual_return):
    """Money to set aside each month to reach `target` in `months` months."""
    remaining = max(0.0, target - saved)
    if remaining <= 0:
        return 0.0
    if months <= 0:
        return None
    r = annual_return / 1200
    if r == 0:
        return remaining / months
    growth = (1 + r) ** months
    shortfall = target - saved * growth
    if shortfall <= 0:
        return 0.0
    return shortfall * r / (growth - 1)


def _balances(conn):
    from dashboard import get_accounts_and_net_worth
    accounts, _ = get_accounts_and_net_worth(conn)
    return {a["account_id"]: a for a in accounts}


def _load_goals(conn):
    return conn.execute(text("""
        SELECT goal_id, goal_name, target_amount, target_date, account_id, saved_manual,
               start_amount, start_date, annual_return
        FROM goals ORDER BY target_date, goal_id
    """)).mappings().all()


def _load_goal(conn, goal_id):
    return conn.execute(text("""
        SELECT goal_id, goal_name, target_amount, target_date, account_id, saved_manual,
               start_amount, start_date, annual_return
        FROM goals WHERE goal_id = :id
    """), {"id": goal_id}).mappings().first()


def _view(row, balances, today):
    target = _f(row["target_amount"])
    target_date = to_date(row["target_date"])
    start_date = to_date(row["start_date"])
    start_amount = _f(row["start_amount"])
    ret = _f(row["annual_return"])

    linked = balances.get(row["account_id"]) if row["account_id"] else None
    account_missing = bool(row["account_id"]) and linked is None
    saved = _f(linked["balance"]) if linked else _f(row["saved_manual"])

    days_left = (target_date - today).days
    months_left = 0 if days_left <= 0 else math.ceil(days_left / DAYS_PER_MONTH)
    done = saved >= target
    overdue = (not done) and days_left < 0
    need = _need(saved, target, months_left, ret)

    # where a straight line from the start would put you today
    total_days = (target_date - start_date).days
    expected = None
    if total_days > 0:
        share = min(1.0, max(0.0, (today - start_date).days / total_days))
        expected = start_amount + (target - start_amount) * share

    if done:
        status = "done"
    elif overdue:
        status = "overdue"
    elif expected is None:
        status = "on_track"
    elif saved >= expected + PACE_TOLERANCE * target:
        status = "ahead"
    elif saved >= expected - PACE_TOLERANCE * target:
        status = "on_track"
    else:
        status = "behind"

    # at the pace so far: how much has been added per month since the start
    elapsed = _months_between(start_date, today)
    pace = None
    projected = None
    if elapsed >= 1:
        pace = (saved - start_amount) / elapsed
        if not done and pace > 0:
            months_needed = math.ceil((target - saved) / pace)
            if months_needed <= 1200:
                projected = add_months(date(today.year, today.month, 1), months_needed).isoformat()

    return {
        "goal_id": row["goal_id"],
        "name": row["goal_name"],
        "target_amount": round(target, 2),
        "target_date": target_date.isoformat(),
        "account_id": row["account_id"],
        "account_name": linked["account_name"] if linked else None,
        "account_missing": account_missing,
        "linked": linked is not None,
        "saved": round(saved, 2),
        "remaining": round(max(0.0, target - saved), 2),
        "progress_pct": round(min(100.0, saved / target * 100), 1) if target else 0,
        "annual_return": ret,
        "days_left": days_left,
        "months_left": months_left,
        "required_monthly": None if need is None else round(need),
        "status": status,
        "pace_monthly": None if pace is None else round(pace),
        "projected_date": projected,
        "start_date": start_date.isoformat(),
    }


def get_goals(conn):
    try:
        rows = _load_goals(conn)
    except Exception as exc:
        print("goals not ready:", exc)
        return {"ready": False, "goals": [], "plan": None}

    today = date.today()
    balances = _balances(conn)
    goals = [_view(r, balances, today) for r in rows]

    try:
        from loans import spare_money
        spare = spare_money(conn)
    except Exception as exc:
        print("spare money skipped:", exc)
        spare = None

    active = [g for g in goals if g["status"] not in ("done", "overdue")]
    required = sum(g["required_monthly"] or 0 for g in active)
    surplus = spare["surplus"] if spare else None
    plan = {
        "active": len(active),
        "required_total": required,
        "surplus": surplus,
        "fits": None if surplus is None or not active else required <= max(0, surplus),
        "gap": None if surplus is None or not active else max(0, required - max(0, surplus)),
    }
    return {"ready": True, "goals": goals, "plan": plan}


def dashboard_summary(conn):
    """A few lines for the Overview: the three goals closest to their deadline."""
    data = get_goals(conn)
    if not data["ready"] or not data["goals"]:
        return None
    open_goals = [g for g in data["goals"] if g["status"] != "done"]
    shown = open_goals[:3] if open_goals else data["goals"][:3]
    return {
        "count": len(data["goals"]),
        "goals": [{k: g[k] for k in ("goal_id", "name", "saved", "target_amount", "progress_pct", "status",
                                      "required_monthly", "target_date")} for g in shown],
        "behind": sum(1 for g in data["goals"] if g["status"] in ("behind", "overdue")),
    }


# ------------------------------------------------------------- changes

def _check(name, target, target_date, account_id, saved, annual_return, must_be_future):
    name = (name or "").strip()
    if not name:
        return "Give the goal a name.", None
    if len(name) > 60:
        return "The name is too long (60 letters at most).", None
    if not target or target <= 0:
        return "The target amount must be more than zero.", None
    if target > 100_000_000:
        return "That target looks too large.", None
    try:
        d = to_date(target_date)
    except Exception:
        return "Pick a valid target date.", None
    if must_be_future and d <= date.today():
        return "Pick a date in the future.", None
    if saved is None or saved < 0:
        return "The amount saved can't be negative.", None
    if annual_return is None or annual_return < 0 or annual_return > MAX_RETURN:
        return f"Expected return should be between 0 and {MAX_RETURN:g}%.", None
    return None, {"name": name, "target": round(target, 2), "target_date": d, "account_id": account_id,
                  "saved": round(saved, 2), "annual_return": round(annual_return, 2)}


def _account_ok(conn, account_id):
    if account_id is None:
        return True
    return account_id in _balances(conn)


def create_goal(conn, name, target_amount, target_date, account_id=None, saved=0.0, annual_return=0.0):
    error, g = _check(name, target_amount, target_date, account_id, saved, annual_return, True)
    if error:
        return error
    balances = _balances(conn)
    if account_id is not None and account_id not in balances:
        return "That account doesn't exist."
    start = _f(balances[account_id]["balance"]) if account_id is not None else g["saved"]
    conn.execute(text("""
        INSERT INTO goals (goal_name, target_amount, target_date, account_id, saved_manual,
                           start_amount, start_date, annual_return)
        VALUES (:name, :target, :target_date, :account_id, :saved, :start, :today, :annual_return)
    """), {**g, "start": start, "today": date.today(),
           "saved": 0 if account_id is not None else g["saved"]})
    conn.commit()
    return None


def update_goal(conn, goal_id, name, target_amount, target_date, account_id=None, saved=0.0, annual_return=0.0):
    row = _load_goal(conn, goal_id)
    if not row:
        return "Goal not found."
    error, g = _check(name, target_amount, target_date, account_id, saved, annual_return, False)
    if error:
        return error
    balances = _balances(conn)
    if account_id is not None and account_id not in balances:
        return "That account doesn't exist."

    params = {**g, "id": goal_id, "saved": 0 if account_id is not None else g["saved"]}
    changed_link = account_id != row["account_id"]
    if changed_link:
        # a different source of progress: measure pace from today
        start = _f(balances[account_id]["balance"]) if account_id is not None else g["saved"]
        params.update({"start": start, "today": date.today()})
        extra = ", start_amount = :start, start_date = :today"
    else:
        extra = ""
    conn.execute(text(f"""
        UPDATE goals SET goal_name = :name, target_amount = :target, target_date = :target_date,
               account_id = :account_id, saved_manual = :saved, annual_return = :annual_return{extra}
        WHERE goal_id = :id
    """), params)
    conn.commit()
    return None


def add_to_goal(conn, goal_id, amount):
    """Add (or, with a negative amount, take out) money for a goal you track by hand."""
    row = _load_goal(conn, goal_id)
    if not row:
        return "Goal not found."
    if row["account_id"]:
        return "This goal follows an account's balance, so move the money in that account instead."
    if not amount:
        return "Enter an amount."
    new_total = _f(row["saved_manual"]) + amount
    if new_total < 0:
        return "That would take the saved amount below zero."
    conn.execute(text("UPDATE goals SET saved_manual = :v WHERE goal_id = :id"),
                 {"v": round(new_total, 2), "id": goal_id})
    conn.commit()
    return None


def delete_goal(conn, goal_id):
    if not _load_goal(conn, goal_id):
        return "Goal not found."
    conn.execute(text("DELETE FROM goals WHERE goal_id = :id"), {"id": goal_id})
    conn.commit()
    return None
