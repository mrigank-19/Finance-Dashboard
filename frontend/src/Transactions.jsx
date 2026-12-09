import { useState, useEffect } from "react";

const API_BASE = "http://127.0.0.1:8000";

function Transactions() {
  const [transactions, setTransactions] = useState([]);

  const fetchTransactions = () => {
    fetch(`${API_BASE}/transactions`)
      .then((res) => res.json())
      .then((data) => setTransactions(data));
  };

  useEffect(() => {
    fetchTransactions();
  }, []);

  return (
    <div>
      <h1>Transactions</h1>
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
