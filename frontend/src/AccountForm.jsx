import { useState } from "react";
import { API_BASE } from "./api";
import Modal from "./Modal";

const TYPES = [
  { key: "bank", label: "Bank account" },
  { key: "cash", label: "Cash" },
  { key: "fd", label: "Fixed deposit" },
];

// Add or edit an account. initial = null/undefined to add, or an account row from /networth to edit.
// onSaved gets the new account list refresh trigger; the parent decides what to reload.
function AccountForm({ initial, defaultType = "bank", onClose, onSaved }) {
  const editing = Boolean(initial);
  const [f, setF] = useState(
    editing
      ? {
          type: initial.account_type,
          name: initial.account_name,
          balance: initial.balance_known ? String(initial.balance) : "",
          rate: initial.interest_rate !== null && initial.interest_rate !== undefined ? String(initial.interest_rate) : "",
          maturity: initial.maturity_date || "",
        }
      : { type: defaultType, name: "", balance: "", rate: "", maturity: "" }
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const change = (e) => setF({ ...f, [e.target.name]: e.target.value });
  const isBank = f.type === "bank";
  const isFd = f.type === "fd";
  const lockedBalance = editing && isBank && initial.has_transactions; // set by its statements from now on
  const balanceOk = f.balance === "" ? isBank : Number(f.balance) >= 0;
  const valid = f.name.trim() !== "" && balanceOk;

  const send = (url, method, body) => {
    setBusy(true);
    fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
      .then((res) => res.json())
      .then((json) => {
        setBusy(false);
        if (json.status === "success") onSaved();
        else setError(json.message || "Could not save.");
      })
      .catch(() => {
        setBusy(false);
        setError("Could not reach the backend.");
      });
  };

  const save = () =>
    send(editing ? `${API_BASE}/accounts/${initial.account_id}` : `${API_BASE}/accounts/manual`, editing ? "PUT" : "POST", {
      account_name: f.name.trim(),
      account_type: editing ? null : f.type,
      balance: f.balance === "" ? null : Number(f.balance),
      interest_rate: (isFd || isBank) && f.rate !== "" ? Number(f.rate) : null,
      maturity_date: isFd && f.maturity ? f.maturity : null,
    });

  return (
    <Modal onClose={onClose}>
      <h2>{editing ? f.name || "Account" : "Add account"}</h2>
      <p className="small muted" style={{ marginBottom: 16 }}>
        {isBank
          ? "Add every bank account you use. Import each bank's statement into its own account and the balance and transactions follow."
          : "For money that isn't in an imported statement. You keep the balance up to date yourself."}
      </p>
      <div className="stack" style={{ gap: 12 }}>
        {!editing && (
          <label className="field">
            <span>Type</span>
            <select className="input" name="type" value={f.type} onChange={change}>
              {TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </label>
        )}
        <div className="field-row">
          <label className="field">
            <span>Name</span>
            <input className="input" name="name" maxLength={30} autoFocus
              placeholder={isBank ? "e.g. HDFC Salary" : isFd ? "e.g. SBI FD" : "e.g. Wallet"} value={f.name} onChange={change} />
          </label>
          {!lockedBalance && (
            <label className="field">
              <span>{isBank ? "Current balance (optional)" : isFd ? "Current value (₹)" : "Balance (₹)"}</span>
              <input className="input" type="number" name="balance" min="0" step="0.01" value={f.balance} onChange={change} />
            </label>
          )}
        </div>
        {lockedBalance && <p className="small muted">The balance comes from this account&apos;s statements, so import a newer one to update it.</p>}
        {(isBank || isFd) && (
          <div className="field-row">
            <label className="field">
              <span>{isBank ? "Savings interest rate (% a year, optional)" : "Interest rate (% a year, optional)"}</span>
              <input className="input" type="number" name="rate" min="0" max="100" step="0.01" value={f.rate} onChange={change} />
            </label>
            {isFd && (
              <label className="field">
                <span>Matures on (optional)</span>
                <input className="input" type="date" name="maturity" value={f.maturity} onChange={change} />
              </label>
            )}
          </div>
        )}
      </div>
      {error && <p className="neg" style={{ marginTop: 12, fontWeight: 600 }}>{error}</p>}
      <div className="btn-row" style={{ justifyContent: "space-between" }}>
        <span>{editing && <button className="btn btn-ghost btn-danger" disabled={busy} onClick={() => send(`${API_BASE}/accounts/${initial.account_id}`, "DELETE")}>Remove</button>}</span>
        <span className="btn-row">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={!valid || busy}>{editing ? "Save" : "Add"}</button>
        </span>
      </div>
    </Modal>
  );
}

export default AccountForm;
