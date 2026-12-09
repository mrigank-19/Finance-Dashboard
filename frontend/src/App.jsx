import { BrowserRouter, Routes, Route, Link } from "react-router-dom";
import DataImport from "./DataImport";
import Transactions from "./Transactions";

function App() {

  return (
    <BrowserRouter>
      <nav>
        <Link to="/">Home</Link> | <Link to="/transactions">Transactions</Link>
      </nav>

      <Routes>
        <Route path="/" element={<DataImport />} />
        <Route path="/transactions" element={<Transactions />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;

