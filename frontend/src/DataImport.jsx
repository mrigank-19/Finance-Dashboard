import { useState, useEffect } from "react";

const API_BASE = "http://127.0.0.1:8000";

function DataImport() {
  const [accountId, setAccountId] = useState(1);
  const [bankFile, setBankFile] = useState(null);
  const [stockFile, setStockFile] = useState(null);
  const [mfFile, setMfFile] = useState(null);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);

  const fetchHistory = () => {
    fetch(`${API_BASE}/import/history`)
      .then((res) => res.json())
      .then((data) => setHistory(data));
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const handleUpload = async (file, endpoint) => {
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);
    formData.append("account_id", accountId);

    const response = await fetch(`${API_BASE}${endpoint}`, {
      method: "POST",
      body: formData,
    });
    const data = await response.json();
    setResult(data);
    fetchHistory();
  };

  return (
    <div>
      <h1>Data Import</h1>

      <label>
        Account ID:{" "}
        <input
          type="number"
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
        />
      </label>

      <div>
        <h3>Bank Statement</h3>
        <input type="file" onChange={(e) => setBankFile(e.target.files[0])} />
        <button onClick={() => handleUpload(bankFile, "/import/transactions")}>
          Upload Bank CSV
        </button>
      </div>

      <div>
        <h3>Stock Holdings</h3>
        <input type="file" onChange={(e) => setStockFile(e.target.files[0])} />
        <button onClick={() => handleUpload(stockFile, "/import/holdings/stocks")}>
          Upload Stock CSV
        </button>
      </div>

      <div>
        <h3>Mutual Fund Holdings</h3>
        <input type="file" onChange={(e) => setMfFile(e.target.files[0])} />
        <button onClick={() => handleUpload(mfFile, "/import/holdings/mf")}>
          Upload MF CSV
        </button>
      </div>

      {result && (
        <div>
          <p>Rows added: {result.rows_added}</p>
          <p>Duplicate rows skipped: {result.duplicate_rows}</p>
        </div>
      )}

      <h2>Import History</h2>
      <table border="1" cellPadding="6">
        <thead>
          <tr>
            <th>Type</th>
            <th>Account</th>
            <th>Rows Added</th>
            <th>Duplicates</th>
            <th>Imported At</th>
          </tr>
        </thead>
        <tbody>
          {history.map((row) => (
            <tr key={row.import_id}>
              <td>{row.import_type}</td>
              <td>{row.account_id}</td>
              <td>{row.number_rows_added}</td>
              <td>{row.duplicate_rows}</td>
              <td>{row.imported_at}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default DataImport;