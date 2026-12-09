import { useState, useEffect } from "react";
import { API_BASE, inrExact, fullDate, displayName } from "./api";

// Side panel with everything about one transaction, plus Edit / Split / Unsplit.
function TransactionDetail({ row, onClose, onEdit, onSplit, onUnsplit }) {
  const [parts, setParts] = useState([]);
  const parentId = row.parent_transaction_id;
  const isCredit = row.txn_type === "credit";
  const name = displayName(row);

  // close on Escape
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // a split part: load its sibling parts (same day + account), regardless of list filters
  useEffect(() => {
    if (!parentId) return;
    let cancelled = false;
    const day = String(row.transaction_date).slice(0, 10);
    fetch(`${API_BASE}/transactions?start_date=${day}&end_date=${day}&account_id=${row.account_id}`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) setParts(data.filter((t) => t.parent_transaction_id === parentId));
      });
    return () => {
      cancelled = true;
    };
  }, [parentId, row.transaction_date, row.account_id, row.category_id, row.amount]);

  const original = parts.reduce((sum, p) => sum + Number(p.amount), 0);

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-label="Transaction details">
        <div className="drawer-top">
          <span className="muted small">Transaction</span>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="d-hero">
          <div className={`d-amount num ${isCredit ? "pos" : ""}`}>
            {isCredit ? "+" : "−"}{inrExact(row.amount)}
          </div>
          <span className="chip">{row.category_name || "Uncategorised"}</span>
        </div>

        <div className="d-card">
          <div className="d-grid">
            <div>
              <small>Account</small>
              <b>{row.account_name}</b>
            </div>
            <div>
              <small>Date</small>
              <b>{fullDate(row.transaction_date)}</b>
            </div>
          </div>
          <div className="d-line">
            <small>{isCredit ? "Received from" : "Paid to"}</small>
            <b>{name}</b>
          </div>
          {row.description && row.description !== name && (
            <div className="d-line">
              <small>Bank description</small>
              <span className="d-raw">{row.description}</span>
            </div>
          )}
          {row.is_recurring ? (
            <div className="d-line">
              <small>Repeats</small>
              <b>↻ Recurring payment</b>
            </div>
          ) : null}
        </div>

        {parentId ? (
          <div className="d-card">
            <div className="card-title" style={{ marginBottom: 8 }}>
              <span>Split</span>
              {parts.length > 0 && <span className="num">of {inrExact(original)}</span>}
            </div>
            <div className="rows">
              {parts.map((p) => (
                <div className={`row ${p.transaction_id === row.transaction_id ? "current" : ""}`} key={p.transaction_id}>
                  <div className="main">
                    <div className="title">{p.category_name || "Uncategorised"}</div>
                    {p.transaction_id === row.transaction_id && <div className="sub">This part</div>}
                  </div>
                  <div className="amt num">{inrExact(p.amount)}</div>
                </div>
              ))}
            </div>
            <button className="btn btn-block" onClick={() => onUnsplit(parentId)}>Undo split</button>
          </div>
        ) : (
          <div className="d-card d-split">
            <div>
              <b>Covers more than one category?</b>
              <small>Divide it, like groceries and gifts in one order.</small>
            </div>
            <button className="btn" onClick={() => onSplit(row)}>Split</button>
          </div>
        )}

        <div className="btn-row d-actions">
          <button className="btn btn-primary" onClick={() => onEdit(row)}>Edit transaction</button>
        </div>
      </aside>
    </div>
  );
}

export default TransactionDetail;
