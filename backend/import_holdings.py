import pandas as pd
from sqlalchemy import text
from db import engine
from statement_reader import StatementError

MAX_PLATFORM = 40

STOCK_COLUMNS = ("Stock Name", "ISIN", "Quantity", "Average Price", "Closing Price")
MF_COLUMNS = ("Mutual Fund Name", "Folio Number", "Total Units", "Average NAV", "Current NAV")


def clean_platform(name):
    """Where the holdings are kept (Groww, Zerodha...). Returns the tidy name, or raises StatementError."""
    tidy = " ".join(str(name or "").split())
    if not tidy:
        raise StatementError("Type the platform these holdings are on, for example Groww.")
    if len(tidy) > MAX_PLATFORM:
        raise StatementError(f"The platform name can be at most {MAX_PLATFORM} characters.")
    return tidy


def _read(file_path, needed, what):
    try:
        df = pd.read_csv(file_path)
    except Exception:
        raise StatementError("Could not read that file as a CSV.")
    df.columns = [str(c).strip() for c in df.columns]
    missing = [c for c in needed if c not in df.columns]
    if missing:
        raise StatementError(f"This doesn't look like a {what} file. Missing columns: {', '.join(missing)}.")
    return df


def import_stock_holdings(file_path, platform):
    platform = clean_platform(platform)
    stocks_df = _read(file_path, STOCK_COLUMNS, "stock holdings")

    committed_rows = 0
    duplicate_rows = 0

    check_stock_query = text("""
        SELECT count(*) FROM holdings
        WHERE LOWER(platform) = LOWER(:platform)
        AND isin = :isin
    """)

    insert_query = text("""
        INSERT INTO holdings (platform, instrument_name, instrument_type, quantity, avg_buy_price, current_price, isin, folio_number)
        VALUES (:platform, :instrument_name, :instrument_type, :quantity, :avg_buy_price, :current_price, :isin, :folio_number)
    """)

    with engine.connect() as conn:
        for i in range(0, len(stocks_df)):
            result = conn.execute(check_stock_query, {
                "platform": platform,
                "isin": stocks_df.iloc[i]['ISIN']
            })
            count = result.scalar()
            if(count == 0):
                committed_rows += 1
                conn.execute(insert_query, {
                    "platform": platform,
                    "instrument_name": stocks_df.iloc[i]['Stock Name'],
                    "instrument_type": "stocks",
                    "quantity": stocks_df.iloc[i]['Quantity'],
                    "avg_buy_price": stocks_df.iloc[i]['Average Price'],
                    "current_price": stocks_df.iloc[i]['Closing Price'],
                    "isin": stocks_df.iloc[i]['ISIN'],
                    "folio_number": None
                })
            else :
                duplicate_rows += 1
                conn.execute(text("""
                    UPDATE holdings
                    SET quantity = :quantity, avg_buy_price = :avg_buy_price, current_price = :current_price
                    WHERE LOWER(platform) = LOWER(:platform) AND isin = :isin
                """), {
                    "quantity": stocks_df.iloc[i]['Quantity'],
                    "avg_buy_price": stocks_df.iloc[i]['Average Price'],
                    "current_price": stocks_df.iloc[i]['Closing Price'],
                    "platform": platform,
                    "isin": stocks_df.iloc[i]['ISIN']
                })
        conn.commit()

    return committed_rows, duplicate_rows

def import_mf_holdings(file_path, platform):
    platform = clean_platform(platform)
    mf_df = _read(file_path, MF_COLUMNS, "mutual fund")

    committed_rows = 0
    duplicate_rows = 0

    check_mf_query = text("""
        SELECT count(*) FROM holdings
        WHERE LOWER(platform) = LOWER(:platform)
        AND folio_number = :folio_number
    """)

    insert_query = text("""
        INSERT INTO holdings (platform, instrument_name, instrument_type, quantity, avg_buy_price, current_price, isin, folio_number)
        VALUES (:platform, :instrument_name, :instrument_type, :quantity, :avg_buy_price, :current_price, :isin, :folio_number)
    """)

    with engine.connect() as conn:
        for i in range(0, len(mf_df)):
            result = conn.execute(check_mf_query, {
                "platform": platform,
                "folio_number": mf_df.iloc[i]['Folio Number']
            })
            count = result.scalar()
            if(count == 0):
                committed_rows += 1
                conn.execute(insert_query, {
                    "platform": platform,
                    "instrument_name": mf_df.iloc[i]['Mutual Fund Name'],
                    "instrument_type": "mf",
                    "quantity": mf_df.iloc[i]['Total Units'],
                    "avg_buy_price": mf_df.iloc[i]['Average NAV'],
                    "current_price": mf_df.iloc[i]['Current NAV'],
                    "isin": None,
                    "folio_number": mf_df.iloc[i]['Folio Number']
                })
            else :
                duplicate_rows += 1
                conn.execute(text("""
                    UPDATE holdings
                    SET quantity = :quantity, avg_buy_price = :avg_buy_price, current_price = :current_price
                    WHERE LOWER(platform) = LOWER(:platform) AND folio_number = :folio_number
                """), {
                    "quantity": mf_df.iloc[i]['Total Units'],
                    "avg_buy_price": mf_df.iloc[i]['Average NAV'],
                    "current_price": mf_df.iloc[i]['Current NAV'],
                    "platform": platform,
                    "folio_number": mf_df.iloc[i]['Folio Number']
                })
        conn.commit()
    return committed_rows, duplicate_rows
