"""Reads a bank statement CSV into one standard shape, whichever bank it came from.

Banks name their columns differently and lay amounts out differently:
    * "Amount" + "Dr / Cr"                      (SBI-style, the original format)
    * "Withdrawal Amt." + "Deposit Amt."        (HDFC, ICICI, Kotak, Axis... one column each way)
    * one signed "Amount" column                (negative = money out)
Dates also vary (01-10-2026 01:22, 01/10/2026, 01-Oct-2026 ...). Dates are read day first (Indian style).

The result has these columns, one row per transaction, in file order:
    stamp       full date and time (midnight when the bank gives no time)
    date_only   the date
    Description text, cut to the 100 characters the database column holds
    Amount      always positive
    txn_type    'debit' or 'credit'
    Balance     running balance after the row, or NaN when the file has none
Rows that are not transactions (opening balance lines, footers, blank rows) are dropped.
"""
import re

import pandas as pd

MAX_DESCRIPTION = 100

DATE_NAMES = ("transactiondate", "txndate", "trandate", "transactiondatetime", "date", "postingdate",
              "bookingdate", "valuedate", "valuedt")
DESC_NAMES = ("description", "narration", "particulars", "transactionremarks", "transactiondescription",
              "transactiondetails", "remarks", "details")
DEBIT_NAMES = ("withdrawalamt", "withdrawalamount", "withdrawalamountinr", "withdrawalamtinr", "withdrawals",
               "withdrawal", "withdrawaldr", "debitamount", "debitamt", "debit", "dr")
CREDIT_NAMES = ("depositamt", "depositamount", "depositamountinr", "depositamtinr", "deposits", "deposit",
                "depositcr", "creditamount", "creditamt", "credit", "cr")
AMOUNT_NAMES = ("amount", "amountinr", "transactionamount", "txnamount", "amt")
TYPE_NAMES = ("drcr", "crdr", "debitcredit", "creditdebit", "transactiontype", "txntype", "type")
BALANCE_NAMES = ("balance", "closingbalance", "runningbalance", "balanceinr", "availablebalance", "bal")

DATE_FORMATS = (
    "%d-%m-%Y %H:%M", "%d-%m-%Y %H:%M:%S", "%d-%m-%Y",
    "%d/%m/%Y %H:%M", "%d/%m/%Y %H:%M:%S", "%d/%m/%Y", "%d/%m/%y", "%d-%m-%y",
    "%d-%b-%Y", "%d-%b-%y", "%d %b %Y", "%d %b %y", "%d-%B-%Y", "%d %B %Y",
    "%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%Y/%m/%d",
)


class StatementError(ValueError):
    """A file we can't read as a bank statement. The message is shown to the user."""


def _norm(name):
    return re.sub(r"[^a-z0-9]", "", str(name).lower())


def _find(columns, exact, prefixes=()):
    """First column whose normalised name is in `exact` (in that order), else one starting with a prefix."""
    by_name = {}
    for col in columns:
        by_name.setdefault(_norm(col), col)
    for name in exact:
        if name in by_name:
            return by_name[name]
    for col in columns:
        n = _norm(col)
        if any(n.startswith(p) for p in prefixes):
            return col
    return None


def _number(series):
    """'1,234.50' / '₹ 1,234.50' / '1,234.50 Cr' -> 1234.5; blanks and junk -> NaN."""
    cleaned = series.astype(str).str.replace(r"[^0-9.\-]", "", regex=True)
    cleaned = cleaned.where(cleaned.str.contains(r"\d"), None)
    return pd.to_numeric(cleaned, errors="coerce")


def _dates(series):
    text_values = series.astype(str).str.strip()
    best, best_count = None, 0
    for fmt in DATE_FORMATS:
        parsed = pd.to_datetime(text_values, format=fmt, errors="coerce")
        count = int(parsed.notna().sum())
        if count > best_count:
            best, best_count = parsed, count
    return best if best is not None else pd.Series(pd.NaT, index=series.index)


def read_statement(file_path):
    try:
        raw = pd.read_csv(file_path, dtype=str, skipinitialspace=True, keep_default_na=False)
    except Exception:
        raise StatementError("Could not read that file as a CSV. Export your statement as CSV and try again.")
    raw.columns = [str(c).strip() for c in raw.columns]
    seen = ", ".join(raw.columns[:12])
    if raw.empty:
        raise StatementError("That file has no rows.")

    cols = list(raw.columns)
    date_col = _find(cols, DATE_NAMES, ("transactiondate", "txndate", "trandate"))
    desc_col = _find(cols, DESC_NAMES, ("narration", "particular", "description", "remark"))
    debit_col = _find(cols, DEBIT_NAMES, ("withdrawal",))
    credit_col = _find(cols, CREDIT_NAMES, ("deposit",))
    amount_col = _find(cols, AMOUNT_NAMES)
    type_col = _find(cols, TYPE_NAMES)
    balance_col = _find(cols, BALANCE_NAMES, ("closingbalance", "balance"))

    missing = []
    if date_col is None:
        missing.append("a date column")
    if desc_col is None:
        missing.append("a description/narration column")
    split = debit_col is not None and credit_col is not None and debit_col != credit_col
    if not split and amount_col is None:
        missing.append("an amount (or separate withdrawal and deposit) columns")
    if missing:
        raise StatementError(f"This doesn't look like a bank statement: no {' or '.join(missing)}. "
                             f"Columns found: {seen}.")

    stamps = _dates(raw[date_col])
    out = pd.DataFrame({"stamp": stamps})
    out["Description"] = raw[desc_col].astype(str).str.strip().str.slice(0, MAX_DESCRIPTION)

    if split:
        debit, credit = _number(raw[debit_col]).abs(), _number(raw[credit_col]).abs()
        is_debit = debit.fillna(0) > 0
        is_credit = ~is_debit & (credit.fillna(0) > 0)
        out["Amount"] = debit.where(is_debit, credit)
        out["txn_type"] = pd.Series(None, index=raw.index, dtype=object)
        out.loc[is_debit, "txn_type"] = "debit"
        out.loc[is_credit, "txn_type"] = "credit"
    else:
        amount = _number(raw[amount_col])
        if type_col is not None:
            first = raw[type_col].astype(str).str.strip().str.upper().str[:1]
            out["txn_type"] = first.map({"D": "debit", "C": "credit"})
            out["Amount"] = amount.abs()
        else:
            out["txn_type"] = amount.map(lambda v: None if pd.isna(v) or v == 0 else ("debit" if v < 0 else "credit"))
            out["Amount"] = amount.abs()

    out["Balance"] = _number(raw[balance_col]) if balance_col is not None else float("nan")

    keep = out["stamp"].notna() & out["Amount"].notna() & (out["Amount"] > 0) & out["txn_type"].notna()
    out = out[keep].reset_index(drop=True)
    if out.empty:
        raise StatementError(f"Found the columns but no transactions I could read. Columns found: {seen}. "
                             "Dates should look like 31-12-2026 or 31/12/2026.")
    out["date_only"] = out["stamp"].dt.date
    return out
