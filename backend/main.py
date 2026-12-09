from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from import_transactions import import_transactions
from import_holdings import import_stock_holdings, import_mf_holdings
import shutil
import os
from db import engine
from sqlalchemy import text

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

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
def read_root():
    return {"message": "Hello from FastAPI"}


@app.post("/import/transactions")
async def import_transactions_endpoint(file: UploadFile = File(...), account_id: int = Form(...)):
    temp_path = f"temp_{file.filename}"
    with open(temp_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    added, duplicates = import_transactions(temp_path, account_id)

    os.remove(temp_path)

    with engine.connect() as conn:
        conn.execute(text("""
            INSERT INTO import_log (account_id, import_type, number_rows_added, duplicate_rows) VALUES (:account_id,:import_type,:number_rows_added, :duplicate_rows)
        """),
            {
                "account_id": account_id,
                "import_type": "bank",
                "number_rows_added": added,
                "duplicate_rows": duplicates
            }
        )
        conn.commit()

    return {"rows_added": added, "duplicate_rows": duplicates}

@app.post("/import/holdings/stocks")
async def import_stock_holdings_endpoint(file: UploadFile = File(...), account_id: int = Form(...)):
    temp_path = f"temp_{file.filename}"
    with open(temp_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    added, duplicates = import_stock_holdings(temp_path, account_id)

    os.remove(temp_path)

    with engine.connect() as conn:
        conn.execute(
            text("""
                INSERT INTO import_log (account_id, import_type, number_rows_added, duplicate_rows) VALUES (:account_id,:import_type,:number_rows_added, :duplicate_rows)
            """),
            {
                "account_id": account_id,
                "import_type": "stock",
                "number_rows_added": added,
                "duplicate_rows": duplicates
            }
        )
        conn.commit()

    return {"rows_added": added, "duplicate_rows": duplicates}

@app.post("/import/holdings/mf")
async def import_mf_holdings_endpoint(file: UploadFile = File(...), account_id: int = Form(...)):
    temp_path = f"temp_{file.filename}"
    with open(temp_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    added, duplicates = import_mf_holdings(temp_path, account_id)

    os.remove(temp_path)

    with engine.connect() as conn:
        conn.execute(
            text("""
                INSERT INTO import_log (account_id, import_type, number_rows_added, duplicate_rows) VALUES (:account_id,:import_type,:number_rows_added, :duplicate_rows)
            """),
            {
                "account_id": account_id,
                "import_type": "mf",
                "number_rows_added": added,
                "duplicate_rows": duplicates
            }
        )
        conn.commit()

    return {"rows_added": added, "duplicate_rows": duplicates}


@app.get("/import/history")
def get_import_history():
    with engine.connect() as conn:
        result = conn.execute(text("""SELECT * FROM import_log ORDER BY imported_at DESC"""))
        rows = [dict(row._mapping) for row in result]
    return rows

@app.get("/accounts")
def get_accounts():
    with engine.connect() as conn:
        result = conn.execute(text("SELECT account_id, account_name FROM accounts"))
        rows = [dict(row._mapping) for row in result]
    return rows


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

    insert_keyword_query = text("""
        INSERT INTO category_keywords (category_id, merchant)
        VALUES (:category_id, :merchant)
    """)

    with engine.connect() as conn:
        result = conn.execute(exists_query, {"transaction_id": transaction_id})
        if result.scalar() == 0:
            return {"status": "not_found", "message": "Transaction not found."}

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

        if txn.merchant:
            keyword_count = conn.execute(check_keyword_query, {"merchant": txn.merchant}).scalar()
            if keyword_count == 0:
                conn.execute(
                    insert_keyword_query,
                    {"category_id": txn.category_id, "merchant": txn.merchant},
                )

        conn.commit()

    return {"status": "success", "message": "Transaction updated."}


@app.get("/transactions")
def get_transactions(
    start_date: str | None = None,
    end_date: str | None = None,
    account_id: int | None = None,
    category_id: int | None = None,
    min_amount: float | None = None,
    max_amount: float | None = None,
):
    conditions = []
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