import { BrowserRouter, Routes, Route, NavLink } from "react-router-dom";
import Dashboard from "./Dashboard";
import Transactions from "./Transactions";
import Recurring from "./Recurring";
import DataImport from "./DataImport";

const icon = {
  home: "M3 11l9-8 9 8M5 10v10h14V10",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  repeat: "M17 2l4 4-4 4M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 01-3 3H3",
  upload: "M12 16V4m0 0l-4 4m4-4l4 4M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3",
};

function NavItem({ to, label, path, end }) {
  return (
    <NavLink to={to} end={end}>
      <svg viewBox="0 0 24 24">
        <path d={path} />
      </svg>
      {label}
    </NavLink>
  );
}

function App() {
  return (
    <BrowserRouter>
      <div className="app">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-mark" />
            Finance
          </div>
          <nav className="nav">
            <NavItem to="/" end label="Overview" path={icon.home} />
            <NavItem to="/transactions" label="Transactions" path={icon.list} />
            <NavItem to="/recurring" label="Recurring" path={icon.repeat} />
            <NavItem to="/import" label="Import" path={icon.upload} />
          </nav>
        </aside>

        <main className="content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/transactions" element={<Transactions />} />
            <Route path="/recurring" element={<Recurring />} />
            <Route path="/import" element={<DataImport />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

export default App;
