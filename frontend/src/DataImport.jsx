import { useState, useEffect } from "react";
import { API_BASE } from "./api";

function UploadCard({ title, hint, button, accountId, endpoint, onResult }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const handleUpload = async () => {
    if (!file || !accountId) return;

    const formData = new FormData();
    formData.append("file", file);
    formData.append("account_id", accountId);

    setBusy(true);
    try {
      const response = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        body: formData,
      });
      const data = await response.json();
      onResult(response.ok ? { ok: true, ...data } : { ok: false });
    } catch {
      onResult({ ok: false });
    }
    setBusy(false);
  };

  return (
    <div className="card upload">
      <div>
        <h3>{title}</h3>
        <p className="small muted">{hint}</p>
      </div>
      <input type="file" accept=".csv" onChange={(e) => setFile(e.target.files[0])} />
      <button className="btn btn-primary" onClick={handleUpload} disabled={!file || !accountId || busy}>
        {busy ? "Uploading…" : button}
      </button>
    </div>
  );
}

function DataImport() {
  const [accounts, setAccounts] = useState([]);
  const [accountId, setAccountId] = useState("");
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);

  const fetchHistory = () => {
    fetch(`${API_BASE}/import/history`)
      .then((res) => res.json())
      .then((data) => setHistory(data));
  };

  useEffect(() => {
    fetchHistory();
    fetch(`${API_BASE}/accounts`)
      .then((res) => res.json())
      .then((data) => {
        const importable = data.filter((a) => a.account_type !== "fd" && a.account_type !== "cash");
        setAccounts(importable);
        if (importable.length > 0) setAccountId(String(importable[0].account_id));
      });
  }, []);

  const handleResult = (r) => {
    setResult(r);
    fetchHistory();
  };

  const accountName = (id) => accounts.find((a) => a.account_id === id)?.account_name ?? `#${id}`;

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Import</h1>
        <label className="field" style={{ minWidth: 220 }}>
          <span>Import into account</span>
          <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.account_id} value={a.account_id}>{a.account_name}</option>
            ))}
          </select>
        </label>
      </div>

      {result && (
        <div className={`toast ${result.ok ? "" : "error"}`}>
          {result.ok
            ? `${result.rows_added} added · ${result.duplicate_rows} duplicates skipped`
            : "Import failed. Check the file and that the backend is running."}
        </div>
      )}

      <div className="grid-4">
        <UploadCard
          title="Bank statement"
          hint="Also refreshes the account balance, bills and net worth."
          button="Upload bank CSV"
          accountId={accountId}
          endpoint="/import/transactions"
          onResult={handleResult}
        />
        <UploadCard
          title="Stock holdings"
          hint="Pick your broker account above."
          button="Upload stock CSV"
          accountId={accountId}
          endpoint="/import/holdings/stocks"
          onResult={handleResult}
        />
        <UploadCard
          title="Mutual funds"
          hint="Pick your MF folio account above."
          button="Upload MF CSV"
          accountId={accountId}
          endpoint="/import/holdings/mf"
          onResult={handleResult}
        />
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
                  <th>Account</th>
                  <th className="r">Added</th>
                  <th className="r">Duplicates</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {history.map((row) => (
                  <tr key={row.import_id}>
                    <td><span className="chip">{row.import_type}</span></td>
                    <td>{accountName(row.account_id)}</td>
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
    </div>
  );
}

export default DataImport;
