import { useState, useEffect } from "react";
import { API_BASE, inr } from "./api";
import Modal from "./Modal";

// Add / edit dialog for a savings goal. initial.goal_id means edit.
function GoalForm({ initial, onClose, onSaved, onDeleted }) {
  const [f, setF] = useState({
    name: initial.name || "",
    target_amount: initial.target_amount ?? "",
    target_date: initial.target_date || "",
    account_id: initial.account_id ? String(initial.account_id) : "",
    saved: initial.linked ? "" : initial.saved ?? "",
    annual_return: initial.annual_return ? String(initial.annual_return) : "",
  });
  const [accounts, setAccounts] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const editing = Boolean(initial.goal_id);

  useEffect(() => {
    fetch(`${API_BASE}/accounts`)
      .then((r) => r.json())
      .then((rows) => setAccounts(rows.filter((a) => a.account_type !== "aa_sandbox")))
      .catch(() => setAccounts([]));
  }, []);

  const change = (e) => setF({ ...f, [e.target.name]: e.target.value });
  const linked = f.account_id !== "";
  const tomorrow = new Date(now + 86400000).toISOString().slice(0, 10);
  const valid = f.name.trim() !== "" && Number(f.target_amount) > 0 && f.target_date !== "";

  // rough preview (ignores expected return)
  let preview = null;
  if (valid && !linked && f.target_date) {
    const days = (new Date(f.target_date) - now) / 86400000;
    const months = Math.ceil(days / 30.44);
    const left = Number(f.target_amount) - Number(f.saved || 0);
    if (months > 0 && left > 0) preview = Math.round(left / months);
  }

  const save = () => {
    setBusy(true);
    const body = {
      name: f.name.trim(),
      target_amount: Number(f.target_amount),
      target_date: f.target_date,
      account_id: linked ? Number(f.account_id) : null,
      saved: linked ? 0 : Number(f.saved || 0),
      annual_return: Number(f.annual_return || 0),
    };
    fetch(editing ? `${API_BASE}/goals/${initial.goal_id}` : `${API_BASE}/goals`, {
      method: editing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
      .then((res) => res.json())
      .then((json) => {
        if (json.status === "success") onSaved();
        else {
          setError(json.message || "Could not save.");
          setBusy(false);
        }
      })
      .catch(() => {
        setError("Could not reach the backend.");
        setBusy(false);
      });
  };

  const remove = () => {
    if (!window.confirm("Remove this goal? Your money and transactions are not touched.")) return;
    fetch(`${API_BASE}/goals/${initial.goal_id}`, { method: "DELETE" })
      .then((res) => res.json())
      .then((json) => (json.status === "success" ? onDeleted() : setError(json.message)))
      .catch(() => setError("Could not reach the backend."));
  };

  return (
    <Modal onClose={onClose}>
      <h2>{editing ? "Edit goal" : "New goal"}</h2>
      <p className="small muted" style={{ marginBottom: 16 }}>
        Say what you are saving for, how much, and by when. You get the monthly amount that gets you there.
      </p>
      <div className="stack" style={{ gap: 12 }}>
        <label className="field">
          <span>What are you saving for?</span>
          <input className="input" name="name" maxLength={60} placeholder="e.g. Trip to Japan" value={f.name} onChange={change} />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Target amount (₹)</span>
            <input className="input" type="number" name="target_amount" min="1" step="any" value={f.target_amount} onChange={change} />
          </label>
          <label className="field">
            <span>Target date</span>
            <input className="input" type="date" name="target_date" min={editing ? undefined : tomorrow} value={f.target_date} onChange={change} />
          </label>
        </div>
        <label className="field">
          <span>Where is the money?</span>
          <select className="input" name="account_id" value={f.account_id} onChange={change}>
            <option value="">I will track it by hand</option>
            {accounts.map((a) => (
              <option key={a.account_id} value={a.account_id}>Follow the balance of {a.account_name}</option>
            ))}
          </select>
        </label>
        {linked ? (
          <p className="small muted">
            Progress is that account&apos;s balance, so use an account (or FD) kept only for this goal.
          </p>
        ) : (
          <label className="field">
            <span>Already saved (₹)</span>
            <input className="input" type="number" name="saved" min="0" step="any" placeholder="0" value={f.saved} onChange={change} />
          </label>
        )}
        <label className="field">
          <span>Expected yearly growth, % (optional)</span>
          <input className="input" type="number" name="annual_return" min="0" max="30" step="0.1" placeholder="0 if it sits in a savings account" value={f.annual_return} onChange={change} />
        </label>
        {preview !== null && Number(f.annual_return || 0) === 0 && (
          <p className="notice">About <b className="num">{inr(preview)}</b> a month to get there.</p>
        )}
      </div>
      {error && <p className="neg" style={{ marginTop: 12, fontWeight: 600 }}>{error}</p>}
      <div className="btn-row" style={{ justifyContent: "space-between" }}>
        <span>{editing && <button className="btn btn-ghost btn-danger" onClick={remove}>Remove</button>}</span>
        <span className="btn-row">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={!valid || busy}>{editing ? "Save" : "Add goal"}</button>
        </span>
      </div>
    </Modal>
  );
}

export default GoalForm;
