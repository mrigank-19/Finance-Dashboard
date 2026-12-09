import { useState, useEffect } from "react";
import { API_BASE } from "./api";
import AccountForm from "./AccountForm.jsx";

// One file upload. `fields` are the extra form values (which account, or which platform).
function UploadCard({ title, hint, button, endpoint, fields, ready, onResult, children }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const handleUpload = async () => {
    if (!file || !ready) return;
    const formData = new FormData();
    formData.append("file", file);
    Object.entries(fields).forEach(([key, value]) => formData.append(key, value));

    setBusy(true);
    try {
      const response = await fetch(`${API_BASE}${endpoint}`, { method: "POST", body: formData });
      const data = await response.json().catch(() => ({}));
      onResult(response.ok ? { ok: true, ...data } : { ok: false, message: typeof data.detail === "string" ? data.detail : "" });
    } catch {
      onResult({ ok: false, message: "" });
    }
    setBusy(false);
  };

  return (
    <div className="card upload">
      <div>
        <h3>{title}</h3>
        <p className="small muted">{hint}</p>
      </div>
      {children}
      <input type="file" accept=".csv" onChange={(e) => setFile(e.target.files[0])} />
      <button className="btn btn-primary" onClick={handleUpload} disabled={!file || !ready || busy}>
        {busy ? "Importing: reading rows, skipping duplicates…" : button}
      </button>
    </div>
  );
}

function DataImport() {
  const [accounts, setAccounts] = useState([]);
  const [accountId, setAccountId] = useState("");
  const [platforms, setPlatforms] = useState([]);
  const [platform, setPlatform] = useState("");
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);

  const fetchHistory = () => {
    fetch(`${API_BASE}/import/history`)
      .then((res) => res.json())
      .then((data) => setHistory(data));
  };

  const loadAccounts = (selectId) => {
    fetch(`${API_BASE}/accounts`)
      .then((res) => res.json())
      .then((data) => {
        const banks = data.filter((a) => a.account_type === "bank");
        setAccounts(banks);
        setAccountId((current) => {
          if (selectId) return String(selectId);
          if (current && banks.some((a) => String(a.account_id) === current)) return current;
          return banks.length > 0 ? String(banks[0].account_id) : "";
        });
      });
  };

  useEffect(() => {
    fetchHistory();
    loadAccounts();
    fetch(`${API_BASE}/investments`)
      .then((res) => res.json())
      .then((data) => {
        const names = [...new Set((data.holdings || []).map((h) => h.platform))];
        setPlatforms(names);
        setPlatform((current) => current || names[0] || "Groww");
      })
      .catch(() => setPlatform((current) => current || "Groww"));
  }, []);

  const handleResult = (r) => {
    setResult(r);
    fetchHistory();
    if (r.ok) {
      fetch(`${API_BASE}/investments`)
        .then((res) => res.json())
        .then((data) => setPlatforms([...new Set((data.holdings || []).map((h) => h.platform))]))
        .catch(() => {});
    }
  };

  const newAccount = () => {
    // pick the account that was just added: the newest bank account
    fetch(`${API_BASE}/accounts`)
      .then((res) => res.json())
      .then((data) => {
        const banks = data.filter((a) => a.account_type === "bank");
        setAccounts(banks);
        if (banks.length > 0) setAccountId(String(Math.max(...banks.map((a) => a.account_id))));
      });
    setAdding(false);
  };

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Import</h1>
      </div>

      {result && (
        <div className={`toast ${result.ok ? "" : "error"}`}>
          {result.ok
            ? `${result.rows_added} added · ${result.duplicate_rows} duplicates skipped`
            : result.message || "Import failed. Check the file and that the backend is running."}
        </div>
      )}

      <div className="grid-2 import-grid">
        <UploadCard
          title="Bank statement"
          hint="One statement per bank account. It adds transactions and refreshes that account's balance, bills and net worth. Most banks' CSV layouts work."
          button="Upload bank CSV"
          endpoint="/import/transactions"
          fields={{ account_id: accountId }}
          ready={Boolean(accountId)}
          onResult={handleResult}
        >
          {accounts.length === 0 ? (
            <p className="small">You haven&apos;t added a bank account yet. <button className="link-btn" onClick={() => setAdding(true)}>Add your bank account</button> first.</p>
          ) : (
            <label className="field">
              <span>Import into</span>
              <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.account_id} value={a.account_id}>{a.account_name}</option>
                ))}
              </select>
              <small><button className="link-btn" onClick={() => setAdding(true)}>+ Add another bank account</button></small>
            </label>
          )}
        </UploadCard>

        <div className="card upload">
          <div>
            <h3>Investments</h3>
            <p className="small muted">Holdings aren&apos;t tied to a bank account. Say which platform they&apos;re kept on, then upload the file.</p>
          </div>
          <label className="field">
            <span>Platform</span>
            <input className="input" list="platform-list" maxLength={40} placeholder="e.g. Groww" value={platform} onChange={(e) => setPlatform(e.target.value)} />
            <datalist id="platform-list">
              {platforms.map((p) => <option key={p} value={p} />)}
            </datalist>
          </label>
          <HoldingsRow title="Stock holdings" button="Upload stock CSV" endpoint="/import/holdings/stocks" platform={platform} onResult={handleResult} />
          <HoldingsRow title="Mutual funds" button="Upload MF CSV" endpoint="/import/holdings/mf" platform={platform} onResult={handleResult} />
        </div>
      </div>

      <div className="card">
        <div className="card-title">Import history</div>
        {history.length === 0 ? (
          <p className="muted">No imports yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="txns">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Into</th>
                  <th className="r">Added</th>
                  <th className="r">Duplicates</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {history.map((row) => (
                  <tr key={row.import_id}>
                    <td><span className="chip">{row.import_type}</span></td>
                    <td>{row.label}</td>
                    <td className="r num">{row.number_rows_added}</td>
                    <td className="r num">{row.duplicate_rows}</td>
                    <td className="muted">{String(row.imported_at).replace("T", " ").slice(0, 16)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {adding && <AccountForm defaultType="bank" onClose={() => setAdding(false)} onSaved={newAccount} />}
    </div>
  );
}

function HoldingsRow({ title, button, endpoint, platform, onResult }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const upload = async () => {
    if (!file || !platform.trim()) return;
    const formData = new FormData();
    formData.append("file", file);
    formData.append("platform", platform.trim());
    setBusy(true);
    try {
      const response = await fetch(`${API_BASE}${endpoint}`, { method: "POST", body: formData });
      const data = await response.json().catch(() => ({}));
      onResult(response.ok ? { ok: true, ...data } : { ok: false, message: typeof data.detail === "string" ? data.detail : "" });
    } catch {
      onResult({ ok: false, message: "" });
    }
    setBusy(false);
  };

  return (
    <div className="holdings-row">
      <b>{title}</b>
      <input type="file" accept=".csv" onChange={(e) => setFile(e.target.files[0])} />
      <button className="btn btn-primary" onClick={upload} disabled={!file || !platform.trim() || busy}>{busy ? "Importing: reading rows, skipping duplicates…" : button}</button>
    </div>
  );
}

export default DataImport;
