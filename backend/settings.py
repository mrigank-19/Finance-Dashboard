"""Stage 12: Settings. Categories manager, matching rules, small app settings, full backup.

Categories are what spending is grouped by. A *rule* is a piece of text (a merchant name) that,
when found in a bank description, puts the transaction in a category.
"Uncategorised" means category_id IS NULL. Transfer is special (every total leaves it out),
so it can't be renamed or removed.
"""
import csv
import io
import re
import zipfile
from datetime import datetime

from sqlalchemy import bindparam, text

from dashboard import TRANSFER_CATEGORY

NAME_MAX = 40
RULE_MIN = 3
RULE_MAX = 30                       # category_keywords.merchant is VARCHAR(30)
RESERVED = {"uncategorised", "uncategorized"}

BACKUP_TABLES = [
    "categories", "category_keywords", "accounts", "transactions", "budgets", "holdings", "import_log",
    "net_worth_history", "loans", "subscription_ignores", "health_history", "goals", "credit_cards",
    "consent_log", "app_settings", "budget_scenarios", "sips",
]


def _f(value):
    return float(value or 0)


# ------------------------------------------------------- small key/value settings

def table_exists(conn, name):
    try:
        conn.execute(text(f"SELECT 1 FROM {name} LIMIT 1"))     # name is always one of our own constants
        return True
    except Exception:
        conn.rollback()
        return False


def get_setting(conn, key, default=None):
    try:
        row = conn.execute(text("SELECT setting_value FROM app_settings WHERE setting_key = :k"), {"k": key}).first()
    except Exception:
        conn.rollback()
        return default
    return row[0] if row and row[0] is not None else default


def set_setting(conn, key, value):
    """Store (or with value None remove) a setting. Returns False when the table is missing."""
    try:
        if value is None:
            conn.execute(text("DELETE FROM app_settings WHERE setting_key = :k"), {"k": key})
        else:
            changed = conn.execute(text("UPDATE app_settings SET setting_value = :v WHERE setting_key = :k"),
                                   {"k": key, "v": str(value)}).rowcount
            if not changed:
                conn.execute(text("INSERT INTO app_settings (setting_key, setting_value) VALUES (:k, :v)"),
                             {"k": key, "v": str(value)})
        conn.commit()
        return True
    except Exception:
        conn.rollback()
        return False


# ------------------------------------------------------------------ categories

def _clean(name):
    return re.sub(r"\s+", " ", (name or "")).strip()


def _name_problem(conn, name, own_id=None):
    if not name:
        return "Give the category a name."
    if len(name) > NAME_MAX:
        return f"Keep the name to {NAME_MAX} characters or fewer."
    if name.lower() in RESERVED:
        return "That name is used for transactions with no category. Pick another."
    rows = conn.execute(text("SELECT category_id FROM categories WHERE LOWER(category_name) = LOWER(:n)"),
                        {"n": name}).scalars().all()
    if any(r != own_id for r in rows):
        return "You already have a category with that name."
    return None


def get_categories_page(conn):
    cats = conn.execute(text("""
        SELECT c.category_id, c.category_name,
               (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.category_id AND t.is_split = FALSE) AS txns,
               (SELECT COALESCE(SUM(t.amount), 0) FROM transactions t
                 WHERE t.category_id = c.category_id AND t.is_split = FALSE AND t.txn_type = 'debit') AS spent,
               (SELECT COUNT(*) FROM budgets b WHERE b.category_id = c.category_id) AS budget_rows
        FROM categories c ORDER BY c.category_name
    """)).mappings().all()
    rules = conn.execute(text("SELECT keyword_id, category_id, merchant FROM category_keywords ORDER BY merchant, keyword_id")).mappings().all()
    by_cat = {}
    for r in rules:
        by_cat.setdefault(r["category_id"], []).append({"rule_id": r["keyword_id"], "text": r["merchant"]})
    uncat = conn.execute(text("SELECT COUNT(*), COALESCE(SUM(CASE WHEN txn_type = 'debit' THEN amount ELSE 0 END), 0) "
                              "FROM transactions WHERE category_id IS NULL AND is_split = FALSE")).first()
    out = []
    for c in cats:
        locked = c["category_name"] == TRANSFER_CATEGORY
        out.append({
            "category_id": c["category_id"], "name": c["category_name"], "locked": locked,
            "transactions": int(c["txns"] or 0), "spent": round(_f(c["spent"]), 2),
            "has_budget": bool(c["budget_rows"]), "rules": by_cat.get(c["category_id"], []),
        })
    return {"categories": out, "uncategorised": {"transactions": int(uncat[0] or 0), "spent": round(_f(uncat[1]), 2)},
            "rule_count": len(rules)}


def add_category(conn, name):
    name = _clean(name)
    problem = _name_problem(conn, name)
    if problem:
        return {"status": "error", "message": problem}
    conn.execute(text("INSERT INTO categories (category_name) VALUES (:n)"), {"n": name})
    conn.commit()
    new_id = conn.execute(text("SELECT category_id FROM categories WHERE category_name = :n"), {"n": name}).scalar()
    return {"status": "success", "message": f"Added {name}.", "category_id": new_id}


def rename_category(conn, category_id, name):
    row = conn.execute(text("SELECT category_name FROM categories WHERE category_id = :c"), {"c": category_id}).first()
    if row is None:
        return {"status": "error", "message": "That category doesn't exist."}
    if row[0] == TRANSFER_CATEGORY:
        return {"status": "error", "message": "Transfer is used by every total in the app, so it keeps its name."}
    name = _clean(name)
    problem = _name_problem(conn, name, own_id=category_id)
    if problem:
        return {"status": "error", "message": problem}
    conn.execute(text("UPDATE categories SET category_name = :n WHERE category_id = :c"), {"n": name, "c": category_id})
    conn.commit()
    return {"status": "success", "message": "Renamed."}


def delete_category(conn, category_id, move_to=None):
    """Remove a category. Its transactions go to `move_to`, or become uncategorised."""
    row = conn.execute(text("SELECT category_name FROM categories WHERE category_id = :c"), {"c": category_id}).first()
    if row is None:
        return {"status": "error", "message": "That category doesn't exist."}
    if row[0] == TRANSFER_CATEGORY:
        return {"status": "error", "message": "Transfer can't be removed. The totals depend on it."}
    target = None
    if move_to is not None:
        if move_to == category_id:
            return {"status": "error", "message": "Pick a different category to move them to."}
        target = conn.execute(text("SELECT category_name FROM categories WHERE category_id = :c"), {"c": move_to}).first()
        if target is None:
            return {"status": "error", "message": "The category to move them to doesn't exist."}
    moved = conn.execute(text("SELECT COUNT(*) FROM transactions WHERE category_id = :c"), {"c": category_id}).scalar() or 0
    if target is not None:
        conn.execute(text("UPDATE transactions SET category_id = :t WHERE category_id = :c"), {"t": move_to, "c": category_id})
        conn.execute(text("UPDATE category_keywords SET category_id = :t WHERE category_id = :c"), {"t": move_to, "c": category_id})
    else:
        conn.execute(text("UPDATE transactions SET category_id = NULL, merchant = NULL WHERE category_id = :c"), {"c": category_id})
        conn.execute(text("DELETE FROM category_keywords WHERE category_id = :c"), {"c": category_id})
    conn.execute(text("DELETE FROM budgets WHERE category_id = :c"), {"c": category_id})
    conn.execute(text("DELETE FROM categories WHERE category_id = :c"), {"c": category_id})
    conn.commit()
    where = f"moved to {target[0]}" if target is not None else "now uncategorised"
    tail = f" {moved} transaction{'s' if moved != 1 else ''} {where}." if moved else ""
    return {"status": "success", "message": f"Removed {row[0]}.{tail}", "moved": int(moved)}


# ------------------------------------------------------------------------ rules

def _rules(conn):
    return [dict(r) for r in conn.execute(text("SELECT keyword_id, category_id, merchant FROM category_keywords ORDER BY keyword_id")).mappings()]


def _apply_rules(conn, rules):
    """Put uncategorised transactions into the category of the first rule found in their description."""
    rules = [r for r in rules if r["merchant"]]
    if not rules:
        return 0
    rows = conn.execute(text("SELECT transaction_id, description FROM transactions WHERE category_id IS NULL AND is_split = FALSE")).mappings().all()
    hits = {}
    for t in rows:
        desc = (t["description"] or "").lower()
        for rule in rules:
            if rule["merchant"].lower() in desc:
                hits[t["transaction_id"]] = (rule["category_id"], rule["merchant"])
                break
    for tid, (cid, merchant) in hits.items():
        conn.execute(text("UPDATE transactions SET category_id = :c, merchant = :m WHERE transaction_id = :t"),
                     {"c": cid, "m": merchant, "t": tid})
    return len(hits)


def add_rule(conn, category_id, rule_text):
    rule_text = _clean(rule_text)
    if len(rule_text) < RULE_MIN:
        return {"status": "error", "message": f"Use at least {RULE_MIN} characters, or the rule would match too much."}
    if len(rule_text) > RULE_MAX:
        return {"status": "error", "message": f"Keep the rule to {RULE_MAX} characters or fewer."}
    cat = conn.execute(text("SELECT category_name FROM categories WHERE category_id = :c"), {"c": category_id}).first()
    if cat is None:
        return {"status": "error", "message": "That category doesn't exist."}
    clash = conn.execute(text("""SELECT c.category_name FROM category_keywords k JOIN categories c ON c.category_id = k.category_id
                                 WHERE LOWER(k.merchant) = LOWER(:m)"""), {"m": rule_text}).first()
    if clash:
        return {"status": "error", "message": f"\"{rule_text}\" is already a rule for {clash[0]}."}
    conn.execute(text("INSERT INTO category_keywords (category_id, merchant) VALUES (:c, :m)"), {"c": category_id, "m": rule_text})
    applied = _apply_rules(conn, [{"category_id": category_id, "merchant": rule_text}])
    conn.commit()
    tail = f" {applied} uncategorised transaction{'s' if applied != 1 else ''} moved to {cat[0]}." if applied else ""
    return {"status": "success", "message": f"Rule added.{tail}", "applied": applied}


def delete_rule(conn, rule_id):
    found = conn.execute(text("SELECT 1 FROM category_keywords WHERE keyword_id = :i"), {"i": rule_id}).first()
    if found is None:
        return {"status": "error", "message": "That rule doesn't exist."}
    conn.execute(text("DELETE FROM category_keywords WHERE keyword_id = :i"), {"i": rule_id})
    conn.commit()
    return {"status": "success", "message": "Rule removed. Transactions already sorted keep their category."}


def recategorise(conn):
    applied = _apply_rules(conn, _rules(conn))
    conn.commit()
    remaining = conn.execute(text("SELECT COUNT(*) FROM transactions WHERE category_id IS NULL AND is_split = FALSE")).scalar() or 0
    msg = f"{applied} transaction{'s' if applied != 1 else ''} sorted." if applied else "Nothing new matched your rules."
    return {"status": "success", "message": msg, "categorised": applied, "remaining": int(remaining)}


# ----------------------------------------------------------------- data and backup

def get_data_summary(conn):
    one = lambda q: conn.execute(text(q)).scalar()
    first, last = conn.execute(text("SELECT MIN(transaction_date), MAX(transaction_date) FROM transactions")).first()
    return {
        "transactions": int(one("SELECT COUNT(*) FROM transactions") or 0),
        "first_date": str(first)[:10] if first else None,
        "last_date": str(last)[:10] if last else None,
        "accounts": int(one("SELECT COUNT(*) FROM accounts") or 0),
        "holdings": int(one("SELECT COUNT(*) FROM holdings") or 0),
        "categories": int(one("SELECT COUNT(*) FROM categories") or 0),
        "rules": int(one("SELECT COUNT(*) FROM category_keywords") or 0),
        "tables": BACKUP_TABLES,
    }


def build_backup(conn):
    """A zip with one CSV per table plus a short readme. Tables that don't exist yet are skipped."""
    buf = io.BytesIO()
    counts = {}
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name in BACKUP_TABLES:
            try:
                result = conn.execute(text(f"SELECT * FROM {name}"))      # fixed list above, never user input
                rows = result.fetchall()
                columns = list(result.keys())
            except Exception:
                conn.rollback()
                continue
            out = io.StringIO()
            writer = csv.writer(out)
            writer.writerow(columns)
            for r in rows:
                writer.writerow(["" if v is None else v for v in r])
            z.writestr(f"{name}.csv", "﻿" + out.getvalue())
            counts[name] = len(rows)
        stamp = datetime.now().strftime("%Y-%m-%d %H:%M")
        lines = [f"Finance dashboard backup, {stamp}", "", "One CSV per table (UTF-8, opens in Excel).", ""]
        lines += [f"{n}.csv: {c} rows" for n, c in counts.items()]
        lines += ["", "This is a copy of your data for safekeeping. Your bank statements are not in it because", "they live in your bank; re-importing them is always safe (duplicates are skipped)."]
        z.writestr("README.txt", "\r\n".join(lines))
    return buf.getvalue(), counts
