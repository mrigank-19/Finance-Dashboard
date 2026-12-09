import { useState, useEffect } from "react";

const API_BASE = "http://127.0.0.1:8000";

function Transactions() {
  const [transactions, setTransactions] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [categories, setCategories] = useState([]);

  const [filters, setFilters] = useState({
    start_date: "",
    end_date: "",
    account_id: "",
    category_id: "",
    min_amount: "",
    max_amount: "",
  });

  const emptyNewTransaction = {
    transaction_date: "",
    account_id: "",
    category_id: "",
    amount: "",
    description: "",
    txn_type: "debit",
    is_recurring: false,
  };

  const [newTransaction, setNewTransaction] = useState(emptyNewTransaction);
  const [addStatus, setAddStatus] = useState("");

  const [editingTransaction, setEditingTransaction] = useState(null);
  const [splitting, setSplitting] = useState(null);

  const fetchTransactions = (activeFilters) => {
    const params = new URLSearchParams();

    Object.entries(activeFilters).forEach(([key, value]) => {
      if (value !== "") {
        params.append(key, value);
      }
    });

    fetch(`${API_BASE}/transactions?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => setTransactions(data));
  };

  const fetchAccounts = () => {
    fetch(`${API_BASE}/accounts`)
      .then((res) => res.json())
      .then((data) => setAccounts(data));
  };

  const fetchCategories = () => {
    fetch(`${API_BASE}/categories`)
      .then((res) => res.json())
      .then((data) => setCategories(data));
  };

  useEffect(() => {
    fetchTransactions(filters);
    fetchAccounts();
    fetchCategories();
  }, []);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters({ ...filters, [name]: value });
  };

  const handleApplyFilters = () => {
    fetchTransactions(filters);
  };

  const handleClearFilters = () => {
    const cleared = {
      start_date: "",
      end_date: "",
      account_id: "",
      category_id: "",
      min_amount: "",
      max_amount: "",
    };
    setFilters(cleared);
    fetchTransactions(cleared);
  };

  const handleNewTransactionChange = (e) => {
    const { name, value, type, checked } = e.target;
    setNewTransaction({
      ...newTransaction,
      [name]: type === "checkbox" ? checked : value,
    });
  };

  const handleAddTransaction = () => {
    fetch(`${API_BASE}/transactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...newTransaction,
        account_id: Number(newTransaction.account_id),
        category_id: Number(newTransaction.category_id),
        amount: Number(newTransaction.amount),
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        setAddStatus(data.message);
        if (data.status === "success") {
          setNewTransaction(emptyNewTransaction);
          fetchTransactions(filters);
        }
      });
  };

  const handleEditClick = (row) => {
    setEditingTransaction({
      transaction_id: row.transaction_id,
      account_id: row.account_id,
      transaction_date: row.transaction_date,
      category_id: row.category_id ?? "",
      amount: row.amount,
      description: row.description,
      merchant: row.merchant ?? "",
      txn_type: row.txn_type,
      is_recurring: !!row.is_recurring,
    });
  };

  const handleEditChange = (e) => {
    const { name, value, type, checked } = e.target;
    setEditingTransaction({
      ...editingTransaction,
      [name]: type === "checkbox" ? checked : value,
    });
  };

  const handleCancelEdit = () => {
    setEditingTransaction(null);
  };

  const handleSaveEdit = () => {
    const { transaction_id, ...body } = editingTransaction;
    fetch(`${API_BASE}/transactions/${transaction_id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        account_id: Number(body.account_id),
        category_id: Number(body.category_id),
        amount: Number(body.amount),
        merchant: body.merchant === "" ? null : body.merchant,
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.status === "success") {
          setEditingTransaction(null);
          fetchTransactions(filters);
        } else {
          alert(data.message);
        }
      });
  };

  const handleSplitClick = (row) => {
    setEditingTransaction(null);
    setSplitting({
      transaction_id: row.transaction_id,
      description: row.description,
      amount: Number(row.amount),
      parts: [
        { category_id: "", amount: "" },
        { category_id: "", amount: "" },
      ],
    });
  };

  const handleSplitPartChange = (index, field, value) => {
    const parts = splitting.parts.map((p, i) =>
      i === index ? { ...p, [field]: value } : p
    );
    setSplitting({ ...splitting, parts });
  };

  const handleAddSplitPart = () => {
    setSplitting({
      ...splitting,
      parts: [...splitting.parts, { category_id: "", amount: "" }],
    });
  };

  const handleRemoveSplitPart = (index) => {
    setSplitting({
      ...splitting,
      parts: splitting.parts.filter((_, i) => i !== index),
    });
  };

  const splitTotal = splitting
    ? splitting.parts.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    : 0;
  const splitRemaining = splitting
    ? Math.round((splitting.amount - splitTotal) * 100) / 100
    : 0;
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
        parts: splitting.parts.map((p) => ({
          category_id: Number(p.category_id),
          amount: Number(p.amount),
        })),
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.status === "success") {
          setSplitting(null);
          fetchTransactions(filters);
        } else {
          alert(data.message);
        }
      });
  };

  const handleUnsplit = (parentId) => {
    if (!window.confirm("Undo this split and restore the original transaction?")) {
      return;
    }
    fetch(`${API_BASE}/transactions/${parentId}/unsplit`, { method: "POST" })
      .then((res) => res.json())
      .then((data) => {
        if (data.status === "success") {
          fetchTransactions(filters);
        } else {
          alert(data.message);
        }
      });
  };

  return (
    <div>
      <h1>Transactions</h1>

      <div style={{ marginBottom: "16px" }}>
        <label>
          From:{" "}
          <input
            type="date"
            name="start_date"
            value={filters.start_date}
            onChange={handleFilterChange}
          />
        </label>{" "}
        <label>
          To:{" "}
          <input
            type="date"
            name="end_date"
            value={filters.end_date}
            onChange={handleFilterChange}
          />
        </label>{" "}
        <label>
          Account:{" "}
          <select
            name="account_id"
            value={filters.account_id}
            onChange={handleFilterChange}
          >
            <option value="">All</option>
            {accounts.map((acc) => (
              <option key={acc.account_id} value={acc.account_id}>
                {acc.account_name}
              </option>
            ))}
          </select>
        </label>{" "}
        <label>
          Category:{" "}
          <select
            name="category_id"
            value={filters.category_id}
            onChange={handleFilterChange}
          >
            <option value="">All</option>
            {categories.map((cat) => (
              <option key={cat.category_id} value={cat.category_id}>
                {cat.category_name}
              </option>
            ))}
          </select>
        </label>{" "}
        <label>
          Min Amount:{" "}
          <input
            type="number"
            name="min_amount"
            value={filters.min_amount}
            onChange={handleFilterChange}
          />
        </label>{" "}
        <label>
          Max Amount:{" "}
          <input
            type="number"
            name="max_amount"
            value={filters.max_amount}
            onChange={handleFilterChange}
          />
        </label>{" "}
        <button onClick={handleApplyFilters}>Apply Filters</button>{" "}
        <button onClick={handleClearFilters}>Clear Filters</button>
      </div>

      <div style={{ marginBottom: "16px", border: "1px solid #ccc", padding: "10px" }}>
        <h3>Add Transaction</h3>
        <label>
          Date:{" "}
          <input
            type="date"
            name="transaction_date"
            value={newTransaction.transaction_date}
            onChange={handleNewTransactionChange}
          />
        </label>{" "}
        <label>
          Account:{" "}
          <select
            name="account_id"
            value={newTransaction.account_id}
            onChange={handleNewTransactionChange}
          >
            <option value="">Select</option>
            {accounts.map((acc) => (
              <option key={acc.account_id} value={acc.account_id}>
                {acc.account_name}
              </option>
            ))}
          </select>
        </label>{" "}
        <label>
          Category:{" "}
          <select
            name="category_id"
            value={newTransaction.category_id}
            onChange={handleNewTransactionChange}
          >
            <option value="">Select</option>
            {categories.map((cat) => (
              <option key={cat.category_id} value={cat.category_id}>
                {cat.category_name}
              </option>
            ))}
          </select>
        </label>{" "}
        <label>
          Amount:{" "}
          <input
            type="number"
            name="amount"
            value={newTransaction.amount}
            onChange={handleNewTransactionChange}
          />
        </label>{" "}
        <label>
          Type:{" "}
          <select
            name="txn_type"
            value={newTransaction.txn_type}
            onChange={handleNewTransactionChange}
          >
            <option value="debit">Debit</option>
            <option value="credit">Credit</option>
          </select>
        </label>{" "}
        <label>
          Description:{" "}
          <input
            type="text"
            name="description"
            value={newTransaction.description}
            onChange={handleNewTransactionChange}
          />
        </label>{" "}
        <label>
          Recurring:{" "}
          <input
            type="checkbox"
            name="is_recurring"
            checked={newTransaction.is_recurring}
            onChange={handleNewTransactionChange}
          />
        </label>{" "}
        <button onClick={handleAddTransaction}>Add Transaction</button>
        {addStatus && <p>{addStatus}</p>}
      </div>

      {splitting && (
        <div style={{ marginBottom: "16px", border: "1px solid #ccc", padding: "10px" }}>
          <h3>
            Split #{splitting.transaction_id}: {splitting.description} (total {splitting.amount})
          </h3>
          {splitting.parts.map((part, index) => (
            <div key={index} style={{ marginBottom: "6px" }}>
              <select
                value={part.category_id}
                onChange={(e) => handleSplitPartChange(index, "category_id", e.target.value)}
              >
                <option value="">Select category</option>
                {categories.map((cat) => (
                  <option key={cat.category_id} value={cat.category_id}>
                    {cat.category_name}
                  </option>
                ))}
              </select>{" "}
              <input
                type="number"
                placeholder="Amount"
                value={part.amount}
                onChange={(e) => handleSplitPartChange(index, "amount", e.target.value)}
              />{" "}
              {splitting.parts.length > 2 && (
                <button onClick={() => handleRemoveSplitPart(index)}>Remove</button>
              )}
            </div>
          ))}
          <p>Remaining: {splitRemaining}</p>
          <button onClick={handleAddSplitPart}>Add part</button>{" "}
          <button onClick={handleSaveSplit} disabled={!splitReady}>
            Save split
          </button>{" "}
          <button onClick={() => setSplitting(null)}>Cancel</button>
        </div>
      )}

      <table border="1" cellPadding="6">
        <thead>
          <tr>
            <th>Transaction Id</th>
            <th>Account Name</th>
            <th>Transaction Date</th>
            <th>Category Name</th>
            <th>Merchant</th>
            <th>Amount</th>
            <th>Cr / Dr</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((row) =>
            editingTransaction && editingTransaction.transaction_id === row.transaction_id ? (
              <tr key={row.transaction_id}>
                <td>{row.transaction_id}</td>
                <td>
                  <select
                    name="account_id"
                    value={editingTransaction.account_id}
                    onChange={handleEditChange}
                  >
                    {accounts.map((acc) => (
                      <option key={acc.account_id} value={acc.account_id}>
                        {acc.account_name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="date"
                    name="transaction_date"
                    value={editingTransaction.transaction_date}
                    onChange={handleEditChange}
                  />
                </td>
                <td>
                  <select
                    name="category_id"
                    value={editingTransaction.category_id}
                    onChange={handleEditChange}
                  >
                    <option value="">Select</option>
                    {categories.map((cat) => (
                      <option key={cat.category_id} value={cat.category_id}>
                        {cat.category_name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="text"
                    name="merchant"
                    value={editingTransaction.merchant}
                    onChange={handleEditChange}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    name="amount"
                    value={editingTransaction.amount}
                    onChange={handleEditChange}
                  />
                </td>
                <td>
                  <select
                    name="txn_type"
                    value={editingTransaction.txn_type}
                    onChange={handleEditChange}
                  >
                    <option value="debit">Debit</option>
                    <option value="credit">Credit</option>
                  </select>
                </td>
                <td>
                  <button onClick={handleSaveEdit}>Save</button>{" "}
                  <button onClick={handleCancelEdit}>Cancel</button>
                </td>
              </tr>
            ) : (
              <tr key={row.transaction_id}>
                <td>
                  {row.transaction_id}
                  {row.parent_transaction_id && ` (split of #${row.parent_transaction_id})`}
                </td>
                <td>{row.account_name}</td>
                <td>{row.transaction_date}</td>
                <td>{row.category_name}</td>
                <td>{row.merchant}</td>
                <td>{row.amount}</td>
                <td>{row.txn_type}</td>
                <td>
                  <button onClick={() => handleEditClick(row)}>Edit</button>{" "}
                  {row.parent_transaction_id ? (
                    <button onClick={() => handleUnsplit(row.parent_transaction_id)}>
                      Unsplit
                    </button>
                  ) : (
                    <button onClick={() => handleSplitClick(row)}>Split</button>
                  )}
                </td>
              </tr>
            )
          )}
        </tbody>
      </table>
    </div>
  );
}

export default Transactions;
