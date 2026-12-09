import { useState } from "react";
import { API_BASE } from "./api";
import Modal from "./Modal";

// Add / edit dialog for a loan. `initial` carries the starting values; initial.loan_id means edit.
function LoanForm({ initial, onClose, onSaved, onDeleted }) {
  const [f, setF] = useState({
    name: initial.name || "",
    lender: initial.lender || "",
    principal: initial.principal ?? "",
    annual_rate: initial.annual_rate ?? "",
    tenure_months: initial.tenure_months ?? "",
    emi: initial.emi ?? "",
    start_date: initial.start_date || "",
    emi_merchant: initial.emi_merchant || "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const editing = Boolean(initial.loan_id);

  const change = (e) => setF({ ...f, [e.target.name]: e.target.value });
  const valid =
    f.name.trim() !== "" && Number(f.principal) > 0 && f.annual_rate !== "" && Number(f.annual_rate) >= 0 &&
    Number(f.tenure_months) >= 1 && f.start_date !== "";

  const save = () => {
    setBusy(true);
    const body = {
      name: f.name.trim(),
      lender: f.lender.trim() || null,
      principal: Number(f.principal),
      annual_rate: Number(f.annual_rate),
      tenure_months: Number(f.tenure_months),
      emi: f.emi === "" ? null : Number(f.emi),
      start_date: f.start_date,
      emi_merchant: f.emi_merchant.trim() || null,
    };
    fetch(editing ? `${API_BASE}/loans/${initial.loan_id}` : `${API_BASE}/loans`, {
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
    if (!window.confirm("Remove this loan from the dashboard? Your transactions are not touched.")) return;
    fetch(`${API_BASE}/loans/${initial.loan_id}`, { method: "DELETE" })
      .then((res) => res.json())
      .then((json) => (json.status === "success" ? onDeleted() : setError(json.message)))
      .catch(() => setError("Could not reach the backend."));
  };

  return (
    <Modal onClose={onClose}>
      <h2>{editing ? "Edit loan" : "Add a loan"}</h2>
      <p className="small muted" style={{ marginBottom: 16 }}>
        Numbers from your sanction letter or loan app. Leave the EMI blank and it is worked out for you.
      </p>
      <div className="stack" style={{ gap: 12 }}>
        <div className="field-row">
          <label className="field">
            <span>Name</span>
            <input className="input" name="name" maxLength={40} placeholder="e.g. Bike loan" value={f.name} onChange={change} />
          </label>
          <label className="field">
            <span>Lender (optional)</span>
            <input className="input" name="lender" maxLength={40} placeholder="e.g. Bajaj Finserv" value={f.lender} onChange={change} />
          </label>
        </div>
        <div className="field-row">
          <label className="field">
            <span>Loan amount (₹)</span>
            <input className="input" type="number" name="principal" min="1" step="any" value={f.principal} onChange={change} />
          </label>
          <label className="field">
            <span>Interest rate (% a year)</span>
            <input className="input" type="number" name="annual_rate" min="0" max="60" step="0.01" value={f.annual_rate} onChange={change} />
          </label>
        </div>
        <div className="field-row">
          <label className="field">
            <span>Tenure (months)</span>
            <input className="input" type="number" name="tenure_months" min="1" max="480" step="1" value={f.tenure_months} onChange={change} />
          </label>
          <label className="field">
            <span>EMI (₹, optional)</span>
            <input className="input" type="number" name="emi" min="0" step="any" placeholder="calculated" value={f.emi} onChange={change} />
          </label>
        </div>
        <div className="field-row">
          <label className="field">
            <span>First EMI date</span>
            <input className="input" type="date" name="start_date" value={f.start_date} onChange={change} />
          </label>
          <label className="field">
            <span>Name in your statement (optional)</span>
            <input className="input" name="emi_merchant" maxLength={100} placeholder="merchant of the EMI debit" value={f.emi_merchant} onChange={change} />
          </label>
        </div>
      </div>
      {error && <p className="neg" style={{ marginTop: 12, fontWeight: 600 }}>{error}</p>}
      <div className="btn-row" style={{ justifyContent: "space-between" }}>
        <span>{editing && <button className="btn btn-ghost btn-danger" onClick={remove}>Remove</button>}</span>
        <span className="btn-row">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={!valid || busy}>{editing ? "Save" : "Add loan"}</button>
        </span>
      </div>
    </Modal>
  );
}

export default LoanForm;
