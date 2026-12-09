from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from import_transactions import import_transactions
from import_holdings import import_stock_holdings, import_mf_holdings, clean_platform
from statement_reader import StatementError
import shutil
import os
from db import engine
from sqlalchemy import text, bindparam
from decimal import Decimal
from datetime import datetime
from recurring import get_recurring, apply_recurring, get_freshness
from dashboard import get_dashboard, snapshot_net_worth
from budgets import (get_budget_overview, set_budget, remove_budget, save_plan_settings, get_simulator, create_scenario,
                     delete_scenario, apply_scenario)
import settings as app_settings
from sips import get_sips, add_sip, update_sip, delete_sip
from health import get_health
from subscriptions import get_subscriptions, hide_subscription, unhide_subscription
from fire import get_fire
from reports import get_report, get_trends, parse_range, default_range, export_transactions, export_summary
from goals import get_goals, create_goal, update_goal, add_to_goal, delete_goal
from idle import get_idle, DEFAULT_MIN_IDLE, DEFAULT_DAYS, DEFAULT_BUFFER_MONTHS
from cards import get_cards, payoff, create_card, update_card, delete_card
from loans import get_loans, get_loan_detail, optimize, create_loan, update_loan, delete_loan
from portfolio import (get_investments, get_net_worth_page, create_manual_account, update_manual_account,
                       delete_manual_account, list_accounts, check_txn_account)

app = FastAPI()


class TransactionCreate(BaseModel):
    account_id: int
    transaction_date: str
    category_id: int
    amount: float
    description: str
    txn_type: str
    is_recurring: bool = False


class TransactionUpdate(BaseModel):
    account_id: int
    transaction_date: str
    category_id: int
    amount: float
    description: str
    merchant: str | None = None
    txn_type: str
    is_recurring: bool = False


class SplitPart(BaseModel):
    category_id: int
    amount: float


class TransactionSplit(BaseModel):
    parts: list[SplitPart]

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
def read_root():
    return {"message": "Hello from FastAPI"}


def _save_upload(file):
    temp_path = f"temp_{os.path.basename(file.filename or 'upload')}.csv"
    with open(temp_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    return temp_path


def _log_import(conn, import_type, added, duplicates, account_id=None, platform=None):
    params = {"account_id": account_id, "import_type": import_type, "added": added, "duplicates": duplicates}
    if platform is None:
        conn.execute(text("""
            INSERT INTO import_log (account_id, import_type, number_rows_added, duplicate_rows)
            VALUES (:account_id, :import_type, :added, :duplicates)
        """), params)
    else:
        conn.execute(text("""
            INSERT INTO import_log (account_id, platform, import_type, number_rows_added, duplicate_rows)
            VALUES (:account_id, :platform, :import_type, :added, :duplicates)
        """), {**params, "platform": platform})
    conn.commit()


def _holdings_ready(conn):
    """True once migration_accounts.sql has been run (holdings and import_log have a platform column)."""
    try:
        conn.execute(text("SELECT platform FROM holdings LIMIT 1"))
        conn.execute(text("SELECT platform FROM import_log LIMIT 1"))
        return True
    except Exception:
        return False


@app.post("/import/transactions")
async def import_transactions_endpoint(file: UploadFile = File(...), account_id: int = Form(...)):
    with engine.connect() as conn:
        problem = check_txn_account(conn, account_id)
    if problem:
        raise HTTPException(status_code=400, detail=problem)

    temp_path = _save_upload(file)
    try:
        added, duplicates = import_transactions(temp_path, account_id)
    except StatementError as problem:
        raise HTTPException(status_code=400, detail=str(problem))
    finally:
        os.remove(temp_path)

    with engine.connect() as conn:
        _log_import(conn, "bank", added, duplicates, account_id=account_id)
        apply_recurring(conn)
        snapshot_net_worth(conn)

    return {"rows_added": added, "duplicate_rows": duplicates}


def _import_holdings(file, platform, importer, import_type):
    try:
        platform = clean_platform(platform)
    except StatementError as problem:
        raise HTTPException(status_code=400, detail=str(problem))
    with engine.connect() as conn:
        if not _holdings_ready(conn):
            raise HTTPException(status_code=400, detail="Run backend/db/migration_accounts.sql in MySQL first, then try again.")

    temp_path = _save_upload(file)
    try:
        added, duplicates = importer(temp_path, platform)
    except StatementError as problem:
        raise HTTPException(status_code=400, detail=str(problem))
    finally:
        os.remove(temp_path)

    with engine.connect() as conn:
        _log_import(conn, import_type, added, duplicates, platform=platform)
        snapshot_net_worth(conn)
    return {"rows_added": added, "duplicate_rows": duplicates}


@app.post("/import/holdings/stocks")
async def import_stock_holdings_endpoint(file: UploadFile = File(...), platform: str = Form("")):
    return _import_holdings(file, platform, import_stock_holdings, "stock")


@app.post("/import/holdings/mf")
async def import_mf_holdings_endpoint(file: UploadFile = File(...), platform: str = Form("")):
    return _import_holdings(file, platform, import_mf_holdings, "mf")


@app.get("/import/history")
def get_import_history():
    with engine.connect() as conn:
        try:
            result = conn.execute(text("""
                SELECT l.*, a.account_name FROM import_log l
                LEFT JOIN accounts a ON a.account_id = l.account_id ORDER BY l.imported_at DESC, l.import_id DESC
            """))
        except Exception:
            result = conn.execute(text("SELECT * FROM import_log ORDER BY imported_at DESC"))
        rows = [dict(row._mapping) for row in result]
    for r in rows:
        r["label"] = r.get("account_name") or r.get("platform") or "-"
    return rows

@app.get("/accounts")
def get_accounts():
    with engine.connect() as conn:
        return list_accounts(conn)


@app.get("/categories")
def get_categories():
    with engine.connect() as conn:
        result = conn.execute(text("SELECT category_id, category_name FROM categories"))
        rows = [dict(row._mapping) for row in result]
    return rows


@app.post("/transactions")
def create_transaction(txn: TransactionCreate):
    check_query = text("""
        SELECT COUNT(*) FROM transactions
        WHERE account_id = :account_id
        AND transaction_date = :transaction_date
        AND amount = :amount
        AND description = :description
    """)

    insert_query = text("""
        INSERT INTO transactions (account_id, transaction_date, category_id, amount, description, txn_type, merchant, is_recurring)
        VALUES (:account_id, :transaction_date, :category_id, :amount, :description, :txn_type, :merchant, :is_recurring)
    """)

    with engine.connect() as conn:
        problem = check_txn_account(conn, txn.account_id)
        if problem:
            return {"status": "error", "message": problem}
        result = conn.execute(
            check_query,
            {
                "account_id": txn.account_id,
                "transaction_date": txn.transaction_date,
                "amount": txn.amount,
                "description": txn.description,
            },
        )
        count = result.scalar()

        if count > 0:
            return {"status": "duplicate", "message": "This transaction already exists."}

        conn.execute(
            insert_query,
            {
                "account_id": txn.account_id,
                "transaction_date": txn.transaction_date,
                "category_id": txn.category_id,
                "amount": txn.amount,
                "description": txn.description,
                "txn_type": txn.txn_type,
                "merchant": None,
                "is_recurring": txn.is_recurring,
            },
        )
        conn.commit()

    return {"status": "success", "message": "Transaction added."}


@app.put("/transactions/{transaction_id}")
def update_transaction(transaction_id: int, txn: TransactionUpdate):
    exists_query = text("SELECT COUNT(*) FROM transactions WHERE transaction_id = :transaction_id")

    update_query = text("""
        UPDATE transactions
        SET account_id = :account_id,
            transaction_date = :transaction_date,
            category_id = :category_id,
            amount = :amount,
            description = :description,
            merchant = :merchant,
            txn_type = :txn_type,
            is_recurring = :is_recurring
        WHERE transaction_id = :transaction_id
    """)

    check_keyword_query = text("SELECT COUNT(*) FROM category_keywords WHERE merchant = :merchant")

    uncategorised_query = text(
        "SELECT transaction_id, description FROM transactions WHERE merchant IS NULL AND is_split = FALSE"
    )
    apply_rule_query = text(
        "UPDATE transactions SET category_id = :category_id, merchant = :merchant "
        "WHERE merchant IS NULL AND transaction_id IN :ids"
    )

    insert_keyword_query = text("""
        INSERT INTO category_keywords (category_id, merchant)
        VALUES (:category_id, :merchant)
    """)

    with engine.connect() as conn:
        result = conn.execute(exists_query, {"transaction_id": transaction_id})
        if result.scalar() == 0:
            return {"status": "not_found", "message": "Transaction not found."}
        problem = check_txn_account(conn, txn.account_id)
        if problem:
            return {"status": "error", "message": problem}

        conn.execute(
            update_query,
            {
                "transaction_id": transaction_id,
                "account_id": txn.account_id,
                "transaction_date": txn.transaction_date,
                "category_id": txn.category_id,
                "amount": txn.amount,
                "description": txn.description,
                "merchant": txn.merchant,
                "txn_type": txn.txn_type,
                "is_recurring": txn.is_recurring,
            },
        )

        also_categorised = 0
        if txn.merchant:
            keyword_count = conn.execute(check_keyword_query, {"merchant": txn.merchant}).scalar()
            if keyword_count == 0:
                conn.execute(
                    insert_keyword_query,
                    {"category_id": txn.category_id, "merchant": txn.merchant},
                )
                # a brand-new rule: apply it right away to other uncategorised transactions
                # (same matching as the importer: merchant text inside the bank description)
                needle = txn.merchant.lower()
                candidates = conn.execute(uncategorised_query).mappings().all()
                matched = [
                    r["transaction_id"] for r in candidates
                    if r["transaction_id"] != transaction_id and needle in (r["description"] or "").lower()
                ]
                for i in range(0, len(matched), 500):
                    conn.execute(
                        apply_rule_query.bindparams(bindparam("ids", expanding=True)),
                        {"category_id": txn.category_id, "merchant": txn.merchant, "ids": matched[i:i + 500]},
                    )
                also_categorised = len(matched)

        conn.commit()

    message = "Transaction updated."
    if also_categorised:
        message += f" {also_categorised} similar transaction{'s' if also_categorised != 1 else ''} categorised too."
    return {"status": "success", "message": message, "also_categorised": also_categorised}


@app.post("/transactions/{transaction_id}/split")
def split_transaction(transaction_id: int, body: TransactionSplit):
    if len(body.parts) < 2:
        return {"status": "error", "message": "A split needs at least 2 parts."}

    cents = Decimal("0.01")
    amounts = [Decimal(str(p.amount)).quantize(cents) for p in body.parts]
    if any(a <= 0 for a in amounts):
        return {"status": "error", "message": "Every part must be greater than 0."}

    select_query = text("""
        SELECT account_id, transaction_date, amount, description, merchant,
               txn_type, parent_transaction_id, is_split
        FROM transactions WHERE transaction_id = :transaction_id
    """)
    insert_query = text("""
        INSERT INTO transactions
            (account_id, transaction_date, category_id, amount, description,
             merchant, txn_type, is_recurring, parent_transaction_id)
        VALUES
            (:account_id, :transaction_date, :category_id, :amount, :description,
             :merchant, :txn_type, FALSE, :parent_id)
    """)
    mark_query = text("UPDATE transactions SET is_split = TRUE WHERE transaction_id = :transaction_id")

    with engine.connect() as conn:
        parent = conn.execute(select_query, {"transaction_id": transaction_id}).mappings().first()

        if parent is None:
            return {"status": "not_found", "message": "Transaction not found."}
        if parent["is_split"] or parent["parent_transaction_id"] is not None:
            return {"status": "error", "message": "This transaction is already split (or is a split part)."}

        parent_amount = Decimal(parent["amount"]).quantize(cents)
        total = sum(amounts)
        if total != parent_amount:
            return {
                "status": "error",
                "message": f"Parts add up to {total}, but the transaction is {parent_amount}.",
            }

        for part, amount in zip(body.parts, amounts):
            conn.execute(insert_query, {
                "account_id": parent["account_id"],
                "transaction_date": parent["transaction_date"],
                "category_id": part.category_id,
                "amount": amount,
                "description": parent["description"],
                "merchant": parent["merchant"],
                "txn_type": parent["txn_type"],
                "parent_id": transaction_id,
            })
        conn.execute(mark_query, {"transaction_id": transaction_id})
        conn.commit()

    return {"status": "success", "message": "Transaction split."}


@app.post("/transactions/{transaction_id}/unsplit")
def unsplit_transaction(transaction_id: int):
    """transaction_id is the ORIGINAL (parent) transaction."""
    check_query = text("SELECT is_split FROM transactions WHERE transaction_id = :transaction_id")
    delete_query = text("DELETE FROM transactions WHERE parent_transaction_id = :transaction_id")
    restore_query = text("UPDATE transactions SET is_split = FALSE WHERE transaction_id = :transaction_id")

    with engine.connect() as conn:
        row = conn.execute(check_query, {"transaction_id": transaction_id}).mappings().first()
        if row is None or not row["is_split"]:
            return {"status": "error", "message": "This transaction is not split."}

        conn.execute(delete_query, {"transaction_id": transaction_id})
        conn.execute(restore_query, {"transaction_id": transaction_id})
        conn.commit()

    return {"status": "success", "message": "Split undone."}


@app.get("/transactions")
def get_transactions(
    start_date: str | None = None,
    end_date: str | None = None,
    account_id: int | None = None,
    category_id: int | None = None,
    min_amount: float | None = None,
    max_amount: float | None = None,
    q: str | None = None,
):
    # split originals are hidden; their child parts are shown instead
    conditions = ["t.is_split = FALSE"]
    params = {}

    if start_date is not None:
        conditions.append("t.transaction_date >= :start_date")
        params["start_date"] = start_date

    if end_date is not None:
        conditions.append("t.transaction_date <= :end_date")
        params["end_date"] = end_date

    if account_id is not None:
        conditions.append("t.account_id = :account_id")
        params["account_id"] = account_id

    if category_id is not None:
        conditions.append("t.category_id = :category_id")
        params["category_id"] = category_id

    if min_amount is not None:
        conditions.append("t.amount >= :min_amount")
        params["min_amount"] = min_amount

    if max_amount is not None:
        conditions.append("t.amount <= :max_amount")
        params["max_amount"] = max_amount

    if q:
        conditions.append("(t.description LIKE :q OR t.merchant LIKE :q)")
        params["q"] = f"%{q}%"

    query = """
        SELECT t.*, a.account_name, c.category_name
        FROM transactions t
        LEFT JOIN accounts a ON t.account_id = a.account_id
        LEFT JOIN categories c ON t.category_id = c.category_id
    """

    if conditions:
        query += " WHERE " + " AND ".join(conditions)

    query += " ORDER BY t.transaction_date DESC, t.transaction_id DESC"

    with engine.connect() as conn:
        result = conn.execute(text(query), params)
        rows = [dict(row._mapping) for row in result]
    return rows


@app.get("/dashboard")
def dashboard(month: str | None = None):
    month_start = None
    if month is not None:
        try:
            month_start = datetime.strptime(month, "%Y-%m").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="month must look like 2026-10")

    with engine.connect() as conn:
        return get_dashboard(conn, month_start)


@app.get("/recurring")
def recurring():
    with engine.connect() as conn:
        series = get_recurring(conn)
        freshness = get_freshness(conn)

    active_debits = [s for s in series if s["status"] == "active" and s["txn_type"] == "debit"]
    return {
        "series": [{k: v for k, v in s.items() if k != "transaction_ids"} for s in series],
        "active_count": sum(1 for s in series if s["status"] == "active"),
        "monthly_commitments": round(sum(s["monthly_cost"] for s in active_debits), 2),
        **freshness,
    }


@app.post("/recurring/detect")
def detect_recurring_now():
    with engine.connect() as conn:
        series_count, flagged = apply_recurring(conn)
    return {"status": "success", "series": series_count, "flagged": flagged}


# ------------------------------------------------------------------ budgets

class BudgetSet(BaseModel):
    amount: float = Field(gt=0)
    rollover: bool = False
    month: str | None = None   # budget applies from this month onward; default = latest month


def _month_or_400(month):
    if month is None:
        return None
    try:
        return datetime.strptime(month, "%Y-%m").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="month must look like 2026-10")


def _latest_month_start(conn):
    latest = conn.execute(text("SELECT MAX(transaction_date) FROM transactions WHERE is_split = FALSE")).scalar()
    base = datetime.fromisoformat(str(latest)[:10]).date() if latest else datetime.today().date()
    return base.replace(day=1)


@app.get("/budgets")
def budgets_overview(month: str | None = None):
    month_start = _month_or_400(month)
    with engine.connect() as conn:
        return get_budget_overview(conn, month_start)


@app.put("/budgets/{category_id}")
def put_budget(category_id: int, body: BudgetSet):
    month_start = _month_or_400(body.month)
    with engine.connect() as conn:
        if month_start is None:
            month_start = _latest_month_start(conn)
        error = set_budget(conn, category_id, month_start, round(body.amount, 2), body.rollover)
    if error:
        return {"status": "error", "message": error}
    return {"status": "success", "message": "Budget saved."}


@app.delete("/budgets/{category_id}")
def delete_budget(category_id: int, month: str | None = None):
    month_start = _month_or_400(month)
    with engine.connect() as conn:
        if month_start is None:
            month_start = _latest_month_start(conn)
        remove_budget(conn, category_id, month_start)
    return {"status": "success", "message": "Budget removed."}


# ------------------------------------------------- investments / net worth

class ManualAccount(BaseModel):
    account_name: str
    account_type: str | None = None        # 'bank', 'cash' or 'fd' (only used when creating)
    balance: float | None = None           # optional for a bank account (its statements set it)
    interest_rate: float | None = None     # bank accounts (savings rate) and fixed deposits
    maturity_date: str | None = None       # fixed deposits only, 2027-03-31


@app.get("/investments")
def investments():
    with engine.connect() as conn:
        return get_investments(conn)


@app.get("/networth")
def net_worth_page():
    with engine.connect() as conn:
        return get_net_worth_page(conn)


@app.post("/accounts/manual")
def add_manual_account(body: ManualAccount):
    try:
        with engine.connect() as conn:
            error = create_manual_account(conn, body.account_name, body.account_type, body.balance,
                                          body.interest_rate, body.maturity_date)
    except Exception as exc:
        print("add account failed:", exc)
        error = "Couldn't save. Has backend/db/migration_stage5.sql been run in MySQL?"
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Account added."}


@app.put("/accounts/{account_id}")
def edit_manual_account(account_id: int, body: ManualAccount):
    try:
        with engine.connect() as conn:
            error = update_manual_account(conn, account_id, body.account_name, body.balance,
                                          body.interest_rate, body.maturity_date)
    except Exception as exc:
        print("update account failed:", exc)
        error = "Couldn't save. Has backend/db/migration_stage5.sql been run in MySQL?"
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Account updated."}


@app.delete("/accounts/{account_id}")
def remove_manual_account(account_id: int):
    with engine.connect() as conn:
        error = delete_manual_account(conn, account_id)
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Account removed."}


# -------------------------------------------------------------------- loans

class LoanBody(BaseModel):
    name: str
    lender: str | None = None
    principal: float
    annual_rate: float
    tenure_months: int
    emi: float | None = None          # leave empty to calculate it from the other numbers
    start_date: str                   # date of the first EMI, 2026-11-05
    emi_merchant: str | None = None   # how the EMI shows up in your statement (optional)


LOAN_HINT = "Couldn't save. Has backend/db/migration_stage6.sql been run in MySQL?"


@app.get("/loans")
def loans_overview():
    with engine.connect() as conn:
        return get_loans(conn)


@app.post("/loans")
def add_loan(body: LoanBody):
    try:
        with engine.connect() as conn:
            error = create_loan(conn, **body.model_dump())
    except Exception as exc:
        print("add loan failed:", exc)
        error = LOAN_HINT
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Loan added."}


@app.get("/loans/{loan_id}")
def loan_detail(loan_id: int):
    with engine.connect() as conn:
        data = get_loan_detail(conn, loan_id)
    if data is None:
        raise HTTPException(status_code=404, detail="Loan not found")
    return data


@app.put("/loans/{loan_id}")
def edit_loan(loan_id: int, body: LoanBody):
    try:
        with engine.connect() as conn:
            error = update_loan(conn, loan_id, **body.model_dump())
    except Exception as exc:
        print("update loan failed:", exc)
        error = LOAN_HINT
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Loan updated."}


@app.delete("/loans/{loan_id}")
def remove_loan(loan_id: int):
    with engine.connect() as conn:
        error = delete_loan(conn, loan_id)
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Loan removed."}


@app.get("/loans/{loan_id}/optimize")
def loan_optimize(loan_id: int, extra: float = 0, lump: float = 0):
    with engine.connect() as conn:
        data = optimize(conn, loan_id, extra, lump)
    if data is None:
        raise HTTPException(status_code=404, detail="Loan not found")
    return data


# ------------------------------------------- subscriptions / health score

class HideBody(BaseModel):
    merchant: str


@app.get("/subscriptions")
def subscriptions():
    with engine.connect() as conn:
        return get_subscriptions(conn)


@app.post("/subscriptions/hide")
def hide_sub(body: HideBody):
    try:
        with engine.connect() as conn:
            error = hide_subscription(conn, body.merchant)
    except Exception as exc:
        print("hide subscription failed:", exc)
        error = "Couldn't save. Has backend/db/migration_stage7.sql been run in MySQL?"
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Hidden."}


@app.delete("/subscriptions/hide")
def unhide_sub(merchant: str):
    try:
        with engine.connect() as conn:
            unhide_subscription(conn, merchant)
    except Exception as exc:
        print("unhide subscription failed:", exc)
        return {"status": "error", "message": "Couldn't save. Has backend/db/migration_stage7.sql been run in MySQL?"}
    return {"status": "success", "message": "Shown again."}


@app.get("/health")
def health():
    with engine.connect() as conn:
        return get_health(conn, record=True)


# ------------------------------------------- goals / idle cash / credit cards

class GoalBody(BaseModel):
    name: str
    target_amount: float
    target_date: str                  # 2027-12-31
    account_id: int | None = None     # follow this account's balance, or leave empty to track by hand
    saved: float = 0                  # already saved (only used when no account is linked)
    annual_return: float = 0          # expected yearly growth, % (optional)


class AddMoneyBody(BaseModel):
    amount: float


class CardBody(BaseModel):
    name: str
    balance: float
    apr: float
    min_payment: float


GOAL_HINT = "Couldn't save. Has backend/db/migration_stage8.sql been run in MySQL?"


@app.get("/goals")
def goals_overview():
    with engine.connect() as conn:
        return get_goals(conn)


@app.post("/goals")
def add_goal(body: GoalBody):
    try:
        with engine.connect() as conn:
            error = create_goal(conn, **body.model_dump())
    except Exception as exc:
        print("add goal failed:", exc)
        error = GOAL_HINT
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Goal added."}


@app.put("/goals/{goal_id}")
def edit_goal(goal_id: int, body: GoalBody):
    try:
        with engine.connect() as conn:
            error = update_goal(conn, goal_id, **body.model_dump())
    except Exception as exc:
        print("update goal failed:", exc)
        error = GOAL_HINT
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Goal updated."}


@app.post("/goals/{goal_id}/add")
def goal_add_money(goal_id: int, body: AddMoneyBody):
    try:
        with engine.connect() as conn:
            error = add_to_goal(conn, goal_id, body.amount)
    except Exception as exc:
        print("goal add failed:", exc)
        error = GOAL_HINT
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Saved."}


@app.delete("/goals/{goal_id}")
def remove_goal(goal_id: int):
    with engine.connect() as conn:
        error = delete_goal(conn, goal_id)
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Goal removed."}


@app.get("/idle")
def idle_cash(min_idle: float = DEFAULT_MIN_IDLE, days: int = DEFAULT_DAYS, buffer_months: float = DEFAULT_BUFFER_MONTHS):
    with engine.connect() as conn:
        return get_idle(conn, min_idle, days, buffer_months)


@app.get("/cards")
def cards_overview():
    with engine.connect() as conn:
        return get_cards(conn)


@app.get("/cards/payoff")
def cards_payoff(extra: float | None = None):
    with engine.connect() as conn:
        return payoff(conn, extra)


@app.post("/cards")
def add_card(body: CardBody):
    try:
        with engine.connect() as conn:
            error = create_card(conn, **body.model_dump())
    except Exception as exc:
        print("add card failed:", exc)
        error = "Couldn't save. Has backend/db/migration_stage8.sql been run in MySQL?"
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Card added."}


@app.put("/cards/{card_id}")
def edit_card(card_id: int, body: CardBody):
    try:
        with engine.connect() as conn:
            error = update_card(conn, card_id, **body.model_dump())
    except Exception as exc:
        print("update card failed:", exc)
        error = "Couldn't save. Has backend/db/migration_stage8.sql been run in MySQL?"
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Card updated."}


@app.delete("/cards/{card_id}")
def remove_card(card_id: int):
    with engine.connect() as conn:
        error = delete_card(conn, card_id)
    return {"status": "error", "message": error} if error else {"status": "success", "message": "Card removed."}


# ------------------------------------------------------------------ reports

def _range_or_400(start, end):
    if not start or not end:
        raise HTTPException(status_code=400, detail="Give both a start and an end date.")
    error, s, e = parse_range(start, end)
    if error:
        raise HTTPException(status_code=400, detail=error)
    return s, e


@app.get("/fire")
def fire(monthly_expense: float | None = None, corpus: float | None = None, monthly_saving: float | None = None,
         return_pct: float | None = None, inflation_pct: float | None = None, swr_pct: float | None = None,
         age: float | None = None, cuts: str | None = None, extra_income: float | None = None):
    with engine.connect() as conn:
        try:
            return get_fire(conn, monthly_expense=monthly_expense, corpus=corpus, monthly_saving=monthly_saving,
                            return_pct=return_pct, inflation_pct=inflation_pct, swr_pct=swr_pct, age=age,
                            cuts=cuts, extra_income=extra_income)
        except ValueError as problem:
            raise HTTPException(status_code=400, detail=str(problem))


@app.get("/reports")
def report(start: str | None = None, end: str | None = None):
    with engine.connect() as conn:
        if not start and not end:
            start, end = default_range(conn)
        s, e = _range_or_400(start, end)
        return get_report(conn, s, e)


@app.get("/reports/trends")
def report_trends(months: int = 6):
    with engine.connect() as conn:
        return get_trends(conn, months)


@app.get("/reports/export")
def report_export(start: str, end: str, kind: str = "transactions"):
    s, e = _range_or_400(start, end)
    if kind not in ("transactions", "summary"):
        raise HTTPException(status_code=400, detail="kind must be 'transactions' or 'summary'.")
    with engine.connect() as conn:
        body = export_transactions(conn, s, e)[0] if kind == "transactions" else export_summary(conn, s, e)
    name = f"finance-{kind}-{s.isoformat()}-to-{e.isoformat()}.csv"
    return Response(content="\ufeff" + body, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ----------------------------------------------- settings, categories, backup

class CategoryBody(BaseModel):
    name: str


class RuleBody(BaseModel):
    category_id: int
    text: str


@app.get("/settings/categories")
def settings_categories():
    with engine.connect() as conn:
        return app_settings.get_categories_page(conn)


@app.post("/settings/categories")
def settings_add_category(body: CategoryBody):
    with engine.connect() as conn:
        return app_settings.add_category(conn, body.name)


@app.put("/settings/categories/{category_id}")
def settings_rename_category(category_id: int, body: CategoryBody):
    with engine.connect() as conn:
        return app_settings.rename_category(conn, category_id, body.name)


@app.delete("/settings/categories/{category_id}")
def settings_delete_category(category_id: int, move_to: int | None = None):
    with engine.connect() as conn:
        return app_settings.delete_category(conn, category_id, move_to)


@app.post("/settings/rules")
def settings_add_rule(body: RuleBody):
    with engine.connect() as conn:
        return app_settings.add_rule(conn, body.category_id, body.text)


@app.delete("/settings/rules/{rule_id}")
def settings_delete_rule(rule_id: int):
    with engine.connect() as conn:
        return app_settings.delete_rule(conn, rule_id)


@app.post("/settings/recategorise")
def settings_recategorise():
    with engine.connect() as conn:
        return app_settings.recategorise(conn)


@app.get("/settings/data")
def settings_data():
    with engine.connect() as conn:
        return app_settings.get_data_summary(conn)


@app.get("/settings/backup")
def settings_backup():
    with engine.connect() as conn:
        content, _counts = app_settings.build_backup(conn)
    name = f"finance-backup-{datetime.now().strftime('%Y-%m-%d')}.zip"
    return Response(content=content, media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ------------------------------------------- zero-based plan and what-if scenarios

class PlanBody(BaseModel):
    mode: str
    expected_income: float | None = None
    savings_target: float = 0


class ScenarioBody(BaseModel):
    name: str
    amounts: dict[str, float]


@app.put("/budget-plan")
def put_budget_plan(body: PlanBody):
    with engine.connect() as conn:
        error = save_plan_settings(conn, body.mode, body.expected_income, body.savings_target)
    if error:
        return {"status": "error", "message": error}
    return {"status": "success", "message": "Saved."}


@app.get("/budget-simulator")
def budget_simulator(month: str | None = None):
    month_start = _month_or_400(month)
    with engine.connect() as conn:
        return get_simulator(conn, month_start)


@app.post("/budget-scenarios")
def add_budget_scenario(body: ScenarioBody):
    with engine.connect() as conn:
        return create_scenario(conn, body.name, body.amounts)


@app.delete("/budget-scenarios/{scenario_id}")
def remove_budget_scenario(scenario_id: int):
    with engine.connect() as conn:
        return delete_scenario(conn, scenario_id)


@app.post("/budget-scenarios/{scenario_id}/apply")
def apply_budget_scenario(scenario_id: int, month: str | None = None):
    month_start = _month_or_400(month)
    with engine.connect() as conn:
        if month_start is None:
            month_start = _latest_month_start(conn)
        return apply_scenario(conn, scenario_id, month_start)


# ------------------------------------------------------------------------- SIPs

class SipBody(BaseModel):
    fund_name: str
    platform: str | None = None
    amount: float
    day_of_month: int
    start_date: str
    match_text: str | None = None
    active: bool = True


@app.get("/sips")
def sips_overview():
    with engine.connect() as conn:
        return get_sips(conn)


@app.post("/sips")
def create_sip(body: SipBody):
    with engine.connect() as conn:
        return add_sip(conn, body.model_dump())


@app.put("/sips/{sip_id}")
def edit_sip(sip_id: int, body: SipBody):
    with engine.connect() as conn:
        return update_sip(conn, sip_id, body.model_dump())


@app.delete("/sips/{sip_id}")
def remove_sip(sip_id: int):
    with engine.connect() as conn:
        return delete_sip(conn, sip_id)
