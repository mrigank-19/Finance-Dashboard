import pandas as pd
from sqlalchemy import text
from db import engine
from categorize import match_category
from statement_reader import read_statement


def update_account_balance(conn, df, account_id):
    """Store the balance from the newest row of the statement as the account's
    current balance. Skipped when the statement is older than data we already have,
    so re-importing an old file can't overwrite a newer balance."""
    balances = df["Balance"]
    if balances.notna().sum() == 0:
        return

    # statements list rows oldest-first or newest-first; on a tie (same timestamp) the newer row
    # is the last one in an oldest-first file and the first one in a newest-first file
    oldest_first = df["stamp"].iloc[0] <= df["stamp"].iloc[-1]
    order = df.index[::-1] if oldest_first else df.index
    with_balance = [i for i in order if pd.notna(balances[i])]
    newest = max(with_balance, key=lambda i: (df.loc[i, "stamp"], -with_balance.index(i)))
    balance = balances[newest]

    latest_in_db = conn.execute(
        text("SELECT MAX(transaction_date) FROM transactions WHERE account_id = :account_id"),
        {"account_id": account_id},
    ).scalar()
    if latest_in_db is not None and df.loc[newest, "stamp"].date() < pd.to_datetime(latest_in_db).date():
        return

    conn.execute(
        text("UPDATE accounts SET current_balance = :balance WHERE account_id = :account_id"),
        {"balance": float(balance), "account_id": account_id},
    )


def import_transactions(file_path, account_id):
    """Raises statement_reader.StatementError for a file that isn't a readable bank statement."""
    df = read_statement(file_path)

    committed_rows = 0
    duplicate_rows = 0

    import_categories = text("""
        SELECT * FROM category_keywords
    """)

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
        res = conn.execute(import_categories)
        rows = [dict(row._mapping) for row in res]
        for i in range(0, len(df)):
            result = conn.execute(
                check_query,
                {
                    "account_id": account_id,
                    "transaction_date": df.iloc[i]["date_only"],
                    "amount": float(df.iloc[i]["Amount"]),
                    "description": df.iloc[i]["Description"],
                },
            )
            count = result.scalar()  # gets the single number back from COUNT(*)
            if count == 0:
                committed_rows += 1
                category_id, merchant = match_category(df.iloc[i]["Description"], rows)
                conn.execute(
                    insert_query,
                    {
                        "account_id": account_id,
                        "transaction_date": df.iloc[i]["date_only"],
                        "category_id": category_id,
                        "amount": float(df.iloc[i]["Amount"]),
                        "description": df.iloc[i]["Description"],
                        "txn_type": df.iloc[i]["txn_type"],
                        "merchant": merchant,
                        "is_recurring": False,  # Placeholder for is_recurring
                    },
                )
            else :
                duplicate_rows += 1

        update_account_balance(conn, df, account_id)
        conn.commit()  # Commit the transaction after all inserts are done

    return committed_rows, duplicate_rows
