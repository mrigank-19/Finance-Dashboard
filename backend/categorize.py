import pandas as pd
from sqlalchemy import text
from db import engine

def match_category(description, keyword_rules):
    for row in keyword_rules:
        merchant = row['merchant']
        category_id = row['category_id']
        if merchant.lower() in description.lower():
            return (category_id, merchant)
    else:
        return (None, None)
def categorize_existing_transactions():
    with engine.connect() as conn:
        keyword_rules = [dict(row._mapping) for row in conn.execute(text("SELECT * FROM category_keywords"))]
        uncategorized = [dict(row._mapping) for row in conn.execute(text("SELECT transaction_id, description FROM transactions WHERE merchant IS NULL"))]

        updated_count = 0
        for txn in uncategorized:
            matching = match_category(txn['description'], keyword_rules)
            if matching[0] is not None:
                conn.execute(
                    text("UPDATE transactions SET category_id = :category_id, merchant = :merchant WHERE transaction_id = :transaction_id"),
                    {"category_id": matching[0], "merchant": matching[1], "transaction_id": txn['transaction_id']}
                )
                updated_count += 1

        conn.commit()
    return updated_count


if __name__ == "__main__": print(categorize_existing_transactions())