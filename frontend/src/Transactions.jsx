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

      <table border="1" cellPadding="6">
        <thead>
          <tr>
            <th>Transaction Id</th>
            <th>Account Name</th>
            <th>Transaction Date</th>
            <th>Category Name</th>
            <th>Amount</th>
            <th>Cr / Dr</th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((row) => (
            <tr key={row.transaction_id}>
              <td>{row.transaction_id}</td>
              <td>{row.account_name}</td>
              <td>{row.transaction_date}</td>
              <td>{row.category_name}</td>
              <td>{row.amount}</td>
              <td>{row.txn_type}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default Transactions;
