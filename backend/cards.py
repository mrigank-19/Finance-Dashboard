"""Stage 8c: credit card payoff optimizer.

Every month, for every card still owing money:
    1. interest = balance * APR / 12 / 100 is added
    2. the card's minimum payment is made
    3. whatever is left of your monthly budget goes to one card at a time, in this order
         avalanche: highest interest rate first (cheapest overall)
         snowball : smallest balance first (quickest first win)
When a card is cleared its minimum rolls into the next one, so the budget stays the same every month.
Simplifications: interest is charged monthly on the whole balance (real cards charge daily and not on
bills paid in full by the due date), and the cards are not used for new spending.
"""
from datetime import date

from sqlalchemy import text

from dashboard import snapshot_net_worth
from loans import simulate, spare_money
from recurring import add_months

MAX_MONTHS = 600
MAX_APR = 100.0
EXTRA_STEPS = (0, 1000, 2000, 5000, 10000)


def _f(value):
    return float(value or 0)


# ------------------------------------------------------------------ cards

def _load_cards(conn):
    return conn.execute(text("""
        SELECT card_id, card_name, balance, apr, min_payment, updated_at
        FROM credit_cards ORDER BY card_id
    """)).mappings().all()


def _load_card(conn, card_id):
    return conn.execute(text("""
        SELECT card_id, card_name, balance, apr, min_payment, updated_at
        FROM credit_cards WHERE card_id = :id
    """), {"id": card_id}).mappings().first()


def total_card_debt(conn):
    return _f(conn.execute(text("SELECT COALESCE(SUM(balance), 0) FROM credit_cards")).scalar())


def _card_view(r):
    balance, apr = _f(r["balance"]), _f(r["apr"])
    updated = r["updated_at"]
    return {
        "card_id": r["card_id"],
        "name": r["card_name"],
        "balance": round(balance, 2),
        "apr": apr,
        "min_payment": round(_f(r["min_payment"]), 2),
        "monthly_interest": round(balance * apr / 1200, 2),
        "updated": updated.date().isoformat() if hasattr(updated, "date") else (str(updated)[:10] if updated else None),
    }


def get_cards(conn):
    try:
        rows = _load_cards(conn)
    except Exception as exc:
        print("cards not ready:", exc)
        return {"ready": False, "cards": [], "totals": None}
    cards = [_card_view(r) for r in rows]
    owing = [c for c in cards if c["balance"] > 0]
    return {
        "ready": True,
        "cards": cards,
        "totals": {
            "balance": round(sum(c["balance"] for c in cards), 2),
            "min_total": round(sum(c["min_payment"] for c in owing), 2),
            "monthly_interest": round(sum(c["monthly_interest"] for c in cards), 2),
            "count": len(cards),
        },
    }


# --------------------------------------------------------------- the maths

def run_plan(cards, budget, method):
    """Pay `cards` off with `budget` a month. cards: [{name, balance, apr, min_payment}]."""
    if method == "avalanche":
        order = sorted(range(len(cards)), key=lambda i: (-cards[i]["apr"], cards[i]["balance"], i))
    else:
        order = sorted(range(len(cards)), key=lambda i: (cards[i]["balance"], -cards[i]["apr"], i))

    bal = [c["balance"] for c in cards]
    cleared = {}
    total_interest = 0.0
    timeline = [round(sum(bal), 2)]
    month = 0
    never = False

    while sum(bal) > 0.005 and month < MAX_MONTHS:
        month += 1
        before = sum(bal)
        for i, c in enumerate(cards):
            if bal[i] > 0.005:
                interest = bal[i] * c["apr"] / 1200
                bal[i] += interest
                total_interest += interest
        left = budget
        for i, c in enumerate(cards):               # minimums first
            if bal[i] > 0.005:
                pay = min(c["min_payment"], bal[i], left)
                bal[i] -= pay
                left -= pay
        for i in order:                              # the rest goes to the target card
            if left <= 0.005:
                break
            if bal[i] > 0.005:
                pay = min(left, bal[i])
                bal[i] -= pay
                left -= pay
        for i in range(len(cards)):
            if bal[i] < 0.005:
                bal[i] = 0.0
                cleared.setdefault(i, month)
        after = sum(bal)
        timeline.append(round(after, 2))
        if after >= before - 1e-9:                   # the balance is not shrinking, it never will
            never = True
            break

    if sum(bal) > 0.005:
        never = True
    return {
        "never": never,
        "months": None if never else month,
        "total_interest": None if never else round(total_interest, 2),
        "total_paid": None if never else round(sum(c["balance"] for c in cards) + total_interest, 2),
        "order": [{"name": cards[i]["name"], "month": m} for i, m in sorted(cleared.items(), key=lambda kv: kv[1])]
                 if not never else [],
        "timeline": timeline if not never else [],
        "target_order": [cards[i]["name"] for i in order],
    }


def _minimum_only(cards):
    """Each card paid with only its own minimum (no rollover). Reuses the loan schedule maths."""
    first_due = add_months(date.today().replace(day=1), 1)
    months, interest, stuck = 0, 0.0, []
    for c in cards:
        sim = simulate(c["balance"], c["apr"], c["min_payment"], first_due)
        if not sim:
            stuck.append(c["name"])
            continue
        months = max(months, len(sim))
        interest += sum(r["interest"] for r in sim)
    if stuck:
        return {"never": True, "stuck": stuck, "months": None, "total_interest": None}
    return {"never": False, "stuck": [], "months": months, "total_interest": round(interest, 2)}


def _suggested_extra(conn):
    try:
        spare = spare_money(conn)
        return spare["suggested_extra"], spare
    except Exception as exc:
        print("spare money skipped:", exc)
        return 0, None


def payoff(conn, extra=None):
    data = get_cards(conn)
    if not data["ready"]:
        return {"ready": False}
    owing = [c for c in data["cards"] if c["balance"] > 0]
    suggested, spare = _suggested_extra(conn)
    if not owing:
        return {"ready": True, "owing": 0, "suggested_extra": suggested}

    cards = [{"name": c["name"], "balance": c["balance"], "apr": c["apr"],
              "min_payment": min(c["min_payment"], c["balance"] * (1 + c["apr"] / 1200))} for c in owing]
    min_total = sum(c["min_payment"] for c in cards)
    default_extra = suggested if suggested else 1000
    extra = default_extra if extra is None else max(0.0, min(float(extra), 10_000_000))
    budget = min_total + extra

    av = run_plan(cards, budget, "avalanche")
    sb = run_plan(cards, budget, "snowball")
    base = _minimum_only(cards)

    verdict = None
    if not av["never"] and not sb["never"]:
        saved = round(sb["total_interest"] - av["total_interest"], 2)
        verdict = {
            "interest_saved": saved if saved > 0.5 else 0,
            "months_diff": sb["months"] - av["months"],
            "same_order": av["target_order"] == sb["target_order"],
            "winner": "avalanche" if saved > 0.5 else "same",
        }

    sensitivity = []
    for step in EXTRA_STEPS:
        r = run_plan(cards, min_total + step, "avalanche")
        sensitivity.append({"extra": step, "never": r["never"], "months": r["months"], "total_interest": r["total_interest"]})

    return {
        "ready": True,
        "owing": len(owing),
        "total_balance": round(sum(c["balance"] for c in cards), 2),
        "min_total": round(min_total, 2),
        "extra": round(extra, 2),
        "budget": round(budget, 2),
        "suggested_extra": suggested,
        "spare": spare,
        "avalanche": av,
        "snowball": sb,
        "minimum_only": base,
        "verdict": verdict,
        "sensitivity": sensitivity,
        "highest_apr": max(c["apr"] for c in cards),
    }


# ----------------------------------------------------------------- changes

def _check(name, balance, apr, min_payment):
    name = (name or "").strip()
    if not name:
        return "Give the card a name.", None
    if len(name) > 60:
        return "The name is too long (60 letters at most).", None
    if balance is None or balance < 0 or balance > 100_000_000:
        return "Enter what you owe on the card (0 if nothing).", None
    if apr is None or apr < 0 or apr > MAX_APR:
        return f"The interest rate should be between 0 and {MAX_APR:g}% a year.", None
    if min_payment is None or min_payment < 0:
        return "The minimum payment can't be negative.", None
    if balance > 0 and min_payment <= 0:
        return "Enter the minimum payment due each month.", None
    return None, {"name": name, "balance": round(balance, 2), "apr": round(apr, 2), "min_payment": round(min_payment, 2)}


def create_card(conn, name, balance, apr, min_payment):
    error, c = _check(name, balance, apr, min_payment)
    if error:
        return error
    conn.execute(text("""
        INSERT INTO credit_cards (card_name, balance, apr, min_payment)
        VALUES (:name, :balance, :apr, :min_payment)
    """), c)
    conn.commit()
    snapshot_net_worth(conn)
    return None


def update_card(conn, card_id, name, balance, apr, min_payment):
    if not _load_card(conn, card_id):
        return "Card not found."
    error, c = _check(name, balance, apr, min_payment)
    if error:
        return error
    conn.execute(text("""
        UPDATE credit_cards SET card_name = :name, balance = :balance, apr = :apr, min_payment = :min_payment
        WHERE card_id = :id
    """), {**c, "id": card_id})
    conn.commit()
    snapshot_net_worth(conn)
    return None


def delete_card(conn, card_id):
    if not _load_card(conn, card_id):
        return "Card not found."
    conn.execute(text("DELETE FROM credit_cards WHERE card_id = :id"), {"id": card_id})
    conn.commit()
    snapshot_net_worth(conn)
    return None
