import { useState } from "react";
import { API_BASE } from "./api";
import Modal from "./Modal";

// Add / edit dialog for a credit card. initial.card_id means edit.
function CardForm({ initial, onClose, onSaved, onDeleted }) {
  const [f, setF] = useState({
    name: initial.name || "",
    balance: initial.balance ?? "",
    apr: initial.apr ?? "",
    min_payment: initial.min_payment ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const editing = Boolean(initial.card_id);

  const change = (e) => setF({ ...f, [e.target.name]: e.target.value });
  const valid = f.name.trim() !== "" && f.balance !== "" && Number(f.balance) >= 0 && f.apr !== "" &&
    (Number(f.balance) === 0 || Number(f.min_payment) > 0);

  const save = () => {
    setBusy(true);
    const body = {
      name: f.name.trim(),
      balance: Number(f.balance),
      apr: Number(f.apr),
      min_payment: Number(f.min_payment || 0),
    };
    fetch(editing ? `${API_BASE}/cards/${initial.card_id}` : `${API_BASE}/cards`, {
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
    if (!window.confirm("Remove this card from the dashboard? Your transactions are not touched.")) return;
    fetch(`${API_BASE}/cards/${initial.card_id}`, { method: "DELETE" })
      .then((res) => res.json())
      .then((json) => (json.status === "success" ? onDeleted() : setError(json.message)))
      .catch(() => setError("Could not reach the backend."));
  };

  return (
    <Modal onClose={onClose}>
      <h2>{editing ? "Edit card" : "Add a credit card"}</h2>
      <p className="small muted" style={{ marginBottom: 16 }}>
        From your latest card statement. Only cards where you carry a balance matter here. Update the balance when a new statement arrives.
      </p>
      <div className="stack" style={{ gap: 12 }}>
        <label className="field">
          <span>Card name</span>
          <input className="input" name="name" maxLength={60} placeholder="e.g. HDFC Regalia" value={f.name} onChange={change} />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Amount you owe (₹)</span>
            <input className="input" type="number" name="balance" min="0" step="any" value={f.balance} onChange={change} />
          </label>
          <label className="field">
            <span>Interest rate (% a year)</span>
            <input className="input" type="number" name="apr" min="0" max="100" step="0.1" placeholder="e.g. 42" value={f.apr} onChange={change} />
          </label>
        </div>
        <label className="field">
          <span>Minimum payment due (₹ a month)</span>
          <input className="input" type="number" name="min_payment" min="0" step="any" value={f.min_payment} onChange={change} />
        </label>
        <p className="small muted">Most Indian cards charge 3 to 3.5% a month, which is 36 to 42% a year.</p>
      </div>
      {error && <p className="neg" style={{ marginTop: 12, fontWeight: 600 }}>{error}</p>}
      <div className="btn-row" style={{ justifyContent: "space-between" }}>
        <span>{editing && <button className="btn btn-ghost btn-danger" onClick={remove}>Remove</button>}</span>
        <span className="btn-row">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={!valid || busy}>{editing ? "Save" : "Add card"}</button>
        </span>
      </div>
    </Modal>
  );
}

export default CardForm;
