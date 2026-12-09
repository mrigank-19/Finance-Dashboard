from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from import_transactions import import_transactions
from import_holdings import import_stock_holdings, import_mf_holdings
import shutil
import os
from db import engine
from sqlalchemy import text

app = FastAPI()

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