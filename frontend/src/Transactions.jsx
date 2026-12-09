import { useState, useEffect } from "react";
import { API_BASE, inrExact, shortDate, displayName } from "./api";
import TransactionDetail from "./TransactionDetail";
import Modal from "./Modal";

const PAGE_SIZE = 50;

const emptyFilters = {
  q: "",
  start_date: "",
  end_date: "",
  account_id: "",
  category_id: "",
  min_amount: "",
  max_amount: "",
};

const todayIso = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in local time

function Transactions() {
  const [transactions, setTransactions] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loaded, setLoaded] = useState(false);

  const [filters, setFilters] = useState(emptyFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [visible, setVisible] = useState(PAGE_SIZE);

  // add / edit dialog
  const [form, setForm] = useState(null); // null = closed
  const [editingId, setEditingId] = useState(null); // null = adding
  const [formError, setFormError] = useState("");

  // split dialog
  const [splitting, setSplitting] = useState(null);

  // detail panel
  const [selectedId, setSelectedId] = useState(null);

  // short confirmation after a save (e.g. "5 similar transactions categorised too")
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const reload = () => setReloadKey((k) => k + 1);

  useEffect(() => {
    fetch(`${API_BASE}/accounts`).then((res) => res.json()).then((list) => setAccounts(list.filter((a) => a.account_type === "bank" || a.account_type === "cash")));
    fetch(`${API_BASE}/categories`).then((res) => res.json()).then(setCategories);
  }, []);

  // refetch (debounced) whenever a filter changes or a save asks for a reload
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([key, value]) => {
        if (value !== "") params.append(key, value);
      });
      fetch(`${API_BASE}/transactions?${params.toString()}`)
        .then((res) => res.json())
        .then((data) => {
          if (!cancelled) {
            setTransactions(data);
            setVisible(PAGE_SIZE);
            setLoaded(true);
          }
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [filters, reloadKey]);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters({ ...filters, [name]: value });
  };

  const activeFilterCount = Object.entries(filters).filter(([key, v]) => key !== "q" && v !== "").length;
  const anyFilter = activeFilterCount > 0 || filters.q !== "";

  // ---------- add / edit ----------
  const openAdd = () => {
    setEditingId(null);
    setFormError("");
    setForm({
      transaction_date: todayIso(),
      account_id: accounts[0] ? String(accounts[0].account_id) : "",
      category_id: "",
      amount: "",
      description: "",
      merchant: "",
      txn_type: "debit",
      is_recurring: false,
    });
  };

  const openEdit = (row) => {
    setEditingId(row.transaction_id);
    setFormError("");
    setForm({
      transaction_date: String(row.transaction_date).slice(0, 10),
      account_id: String(row.account_id),
      category_id: row.category_id ? String(row.category_id) : "",
      amount: String(row.amount),
      description: row.description ?? "",
      merchant: row.merchant ?? "",
      txn_type: row.txn_type,
      is_recurring: !!row.is_recurring,
    });
  };

  const handleFormChange = (e) => {
    const { name, value, type, checked } = e.target;
    setForm({ ...form, [name]: type === "checkbox" ? checked : value });
  };

  const formValid =
    form &&
    form.transaction_date &&
    form.account_id &&
    form.category_id &&
    Number(form.amount) > 0 &&
    form.description.trim() !== "";

  const handleSaveForm = () => {
    const isEdit = editingId !== null;
    const body = {
      account_id: Number(form.account_id),
      transaction_date: form.transaction_date,
      category_id: Number(form.category_id),
      amount: Number(form.amount),
      description: form.description.trim(),
      txn_type: form.txn_type,
      is_recurring: form.is_recurring,
    };
    if (isEdit) body.merchant = form.merchant.trim() === "" ? null : form.merchant.trim();

    fetch(isEdit ? `${API_BASE}/transactions/${editingId}` : `${API_BASE}/transactions`, {
      method: isEdit ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.status === "success") {
          setForm(null);
          if (data.also_categorised > 0) setNotice(data.message);
          reload();
        } else {
          setFormError(data.message || "Could not save.");
        }
      })
      .catch(() => setFormError("Could not reach the backend."));
  };

  // ---------- split ----------
  const openSplit = (row) => {
    setSplitting({
      transaction_id: row.transaction_id,
      description: displayName(row),
      amount: Number(row.amount),
      error: "",
      parts: [
        { category_id: "", amount: "" },
        { category_id: "", amount: "" },
      ],
    });
  };

  const changeSplitPart = (index, field, value) => {
    const parts = splitting.parts.map((p, i) => (i === index ? { ...p, [field]: value } : p));
    setSplitting({ ...splitting, parts });
  };

  const splitTotal = splitting ? splitting.parts.reduce((sum, p) => sum + (Number(p.amount) || 0), 0) : 0;
  const splitRemaining = splitting ? Math.round((splitting.amount - splitTotal) * 100) / 100 : 0;
  const splitReady =
    splitting &&
    splitting.parts.length >= 2 &&
    splitRemaining === 0 &&
    splitting.parts.every((p) => p.category_id !== "" && Number(p.amount) > 0);

  const handleSaveSplit = () => {
    fetch(`${API_BASE}/transactions/${splitting.transaction_id}/split`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        parts: splitting.parts.map((p) => ({ category_id: Number(p.category_id), amount: Number(p.amount) })),
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.status === "success") {
          setSplitting(null);
          reload();
        } else {
          setSplitting({ ...splitting, error: data.message });
        }
      });
  };

  const handleUnsplit = (parentId) => {
    if (!window.confirm("Undo this split and restore the original transaction?")) return;
    fetch(`${API_BASE}/transactions/${parentId}/unsplit`, { method: "POST" })
      .then((res) => res.json())
      .then((data) => {
        if (data.status === "success") reload();
        else alert(data.message);
      });
  };

  const shown = transactions.slice(0, visible);
  // the panel reads the live row, so it shows fresh values after an edit; it hides while a dialog is open
  const selected = selectedId === null ? null : transactions.find((t) => t.transaction_id === selectedId);

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Transactions</h1>
        <button className="btn btn-primary" onClick={openAdd}>+ Add</button>
      </div>

      {notice && <div className="toast">{notice}</div>}

      <div className="toolbar" style={{ marginBottom: 0 }}>
        <input
          className="input search"
          type="search"
          name="q"
          placeholder="Search merchant or description"
          value={filters.q}
          onChange={handleFilterChange}
        />
        <button className="btn" onClick={() => setShowFilters(!showFilters)}>
          Filters{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ""}
        </button>
        {anyFilter && (
          <button className="btn btn-ghost" onClick={() => setFilters(emptyFilters)}>Clear</button>
        )}
      </div>

      {showFilters && (
        <div className="card filters">
          <div className="field-row">
            <label className="field">
              <span>From</span>
              <input className="input" type="date" name="start_date" value={filters.start_date} onChange={handleFilterChange} />
            </label>
            <label className="field">
              <span>To</span>
              <input className="input" type="date" name="end_date" value={filters.end_date} onChange={handleFilterChange} />
            </label>
            <label className="field">
              <span>Account</span>
              <select className="input" name="account_id" value={filters.account_id} onChange={handleFilterChange}>
                <option value="">All accounts</option>
                {accounts.map((a) => (
                  <option key={a.account_id} value={a.account_id}>{a.account_name}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Category</span>
              <select className="input" name="category_id" value={filters.category_id} onChange={handleFilterChange}>
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c.category_id} value={c.category_id}>{c.category_name}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Min amount</span>
              <input className="input" type="number" name="min_amount" value={filters.min_amount} onChange={handleFilterChange} />
            </label>
            <label className="field">
              <span>Max amount</span>
              <input className="input" type="number" name="max_amount" value={filters.max_amount} onChange={handleFilterChange} />
            </label>
          </div>
        </div>
      )}

      <div className="card" style={{ padding: "16px 8px" }}>
        {!loaded ? (
          <p className="muted" style={{ padding: "0 12px" }}>Loading…</p>
        ) : transactions.length === 0 ? (
          <div className="empty">
            <h3>{anyFilter ? "No matches" : "No transactions yet"}</h3>
            <p>{anyFilter ? "Try loosening your search or filters." : "Import a statement or add one by hand."}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="txns">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Details</th>
                  <th>Category</th>
                  {accounts.length > 1 && <th className="hide-sm">Account</th>}
                  <th className="r">Amount</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <tr
                    key={row.transaction_id}
                    className="clickable"
                    tabIndex={0}
                    onClick={() => setSelectedId(row.transaction_id)}
                    onKeyDown={(e) => e.key === "Enter" && setSelectedId(row.transaction_id)}
                  >
                    <td className="muted num" style={{ whiteSpace: "nowrap" }}>{shortDate(row.transaction_date)}</td>
                    <td className="desc" title={row.description}>
                      <b>
                        {displayName(row)}
                        {row.is_recurring ? <span className="badge" title="Recurring">↻</span> : null}
                        {row.parent_transaction_id ? <span className="badge" title={`Part of #${row.parent_transaction_id}`}>split</span> : null}
                      </b>
                    </td>
                    <td><span className={`chip ${row.category_name ? "" : "todo"}`}>{row.category_name || "Uncategorised"}</span></td>
                    {accounts.length > 1 && <td className="hide-sm muted">{row.account_name}</td>}
                    <td className={`r num ${row.txn_type === "credit" ? "pos" : ""}`} style={{ whiteSpace: "nowrap", fontWeight: 600 }}>
                      {row.txn_type === "credit" ? "+" : "−"}{inrExact(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {loaded && transactions.length > 0 && (
        <div className="btn-row" style={{ justifyContent: "center" }}>
          <span className="muted small">Showing {shown.length} of {transactions.length}</span>
          {visible < transactions.length && (
            <button className="btn" onClick={() => setVisible(visible + PAGE_SIZE)}>Show more</button>
          )}
        </div>
      )}

      {selected && !form && !splitting && (
        <TransactionDetail
          key={selected.transaction_id}
          row={selected}
          onClose={() => setSelectedId(null)}
          onEdit={openEdit}
          onSplit={openSplit}
          onUnsplit={handleUnsplit}
        />
      )}

      {form && (
        <Modal onClose={() => setForm(null)}>
          <h2>{editingId === null ? "Add transaction" : "Edit transaction"}</h2>
          <p className="small muted" style={{ marginBottom: 16 }}>
            {editingId === null
              ? "Entered by hand, so it won't be matched to a merchant."
              : "Setting a merchant teaches the app to recognise it next time."}
          </p>

          <div className="stack" style={{ gap: 12 }}>
            <div className="field-row">
              <label className="field">
                <span>Date</span>
                <input className="input" type="date" name="transaction_date" value={form.transaction_date} onChange={handleFormChange} />
              </label>
              <label className="field">
                <span>Amount (₹)</span>
                <input className="input" type="number" name="amount" min="0" step="0.01" value={form.amount} onChange={handleFormChange} />
              </label>
            </div>
            <div className="field-row">
              <label className="field">
                <span>Account</span>
                <select className="input" name="account_id" value={form.account_id} onChange={handleFormChange}>
                  {accounts.map((a) => (
                    <option key={a.account_id} value={a.account_id}>{a.account_name}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Category</span>
                <select className="input" name="category_id" value={form.category_id} onChange={handleFormChange}>
                  <option value="">Choose…</option>
                  {categories.map((c) => (
                    <option key={c.category_id} value={c.category_id}>{c.category_name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="field-row">
              <label className="field">
                <span>Type</span>
                <select className="input" name="txn_type" value={form.txn_type} onChange={handleFormChange}>
                  <option value="debit">Money out (debit)</option>
                  <option value="credit">Money in (credit)</option>
                </select>
              </label>
              {editingId !== null && (
                <label className="field">
                  <span>Merchant</span>
                  <input className="input" type="text" name="merchant" value={form.merchant} onChange={handleFormChange} />
                </label>
              )}
            </div>
            <label className="field">
              <span>Description</span>
              <input className="input" type="text" name="description" value={form.description} onChange={handleFormChange} />
            </label>
            <label className="check">
              <input type="checkbox" name="is_recurring" checked={form.is_recurring} onChange={handleFormChange} />
              Recurring payment
            </label>
          </div>

          {formError && <p className="neg" style={{ marginTop: 12, fontWeight: 600 }}>{formError}</p>}

          <div className="btn-row">
            <button className="btn" onClick={() => setForm(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSaveForm} disabled={!formValid}>
              {editingId === null ? "Add transaction" : "Save changes"}
            </button>
          </div>
        </Modal>
      )}

      {splitting && (
        <Modal onClose={() => setSplitting(null)}>
          <h2>Split transaction</h2>
          <p className="small muted" style={{ marginBottom: 16 }}>
            {splitting.description} · {inrExact(splitting.amount)}. Divide it across categories; the parts must add up exactly.
          </p>

          {splitting.parts.map((part, index) => (
            <div className="split-line" key={index}>
              <select className="input" value={part.category_id} onChange={(e) => changeSplitPart(index, "category_id", e.target.value)}>
                <option value="">Category…</option>
                {categories.map((c) => (
                  <option key={c.category_id} value={c.category_id}>{c.category_name}</option>
                ))}
              </select>
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                placeholder="Amount"
                value={part.amount}
                onChange={(e) => changeSplitPart(index, "amount", e.target.value)}
              />
              {splitting.parts.length > 2 ? (
                <button
                  className="btn btn-ghost"
                  onClick={() => setSplitting({ ...splitting, parts: splitting.parts.filter((_, i) => i !== index) })}
                >
                  ✕
                </button>
              ) : (
                <span />
              )}
            </div>
          ))}

          <button
            className="btn btn-ghost"
            onClick={() => setSplitting({ ...splitting, parts: [...splitting.parts, { category_id: "", amount: "" }] })}
          >
            + Add part
          </button>

          <p className={`remaining num ${splitRemaining === 0 ? "pos" : ""}`}>
            {splitRemaining === 0 ? "Balanced ✓" : `Remaining: ${inrExact(splitRemaining)}`}
          </p>
          {splitting.error && <p className="neg" style={{ marginTop: 8, fontWeight: 600 }}>{splitting.error}</p>}

          <div className="btn-row">
            <button className="btn" onClick={() => setSplitting(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSaveSplit} disabled={!splitReady}>Save split</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default Transactions;
