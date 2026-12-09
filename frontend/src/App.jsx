import { useState } from "react";
import { BrowserRouter, Routes, Route, NavLink } from "react-router-dom";
import Dashboard from "./Dashboard";
import Transactions from "./Transactions";
import Budgets from "./Budgets";
import Investments from "./Investments";
import NetWorth from "./NetWorth";
import Loans from "./Loans";
import LoanDetail from "./LoanDetail";
import Health from "./Health.jsx";
import Goals from "./Goals.jsx";
import Reports from "./Reports.jsx";
import Recurring from "./Recurring";
import DataImport from "./DataImport";

const icon = {
  home: "M3 11l9-8 9 8M5 10v10h14V10",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  trend: "M3 17l6-6 4 4 8-8M15 7h6v6",
  bank: "M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18",
  pie: "M12 3a9 9 0 109 9h-9V3zM15 3.5A9 9 0 0120.5 9H15V3.5z",
  repeat: "M17 2l4 4-4 4M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 01-3 3H3",
  chart: "M4 20V11M10 20V4M16 20v-6M22 20H2",
  flag: "M5 21V4m0 0h11l-2.5 4L16 12H5",
  percent: "M19 5L5 19M6.5 9a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM17.5 20a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  upload: "M12 16V4m0 0l-4 4m4-4l4 4M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3",
};

function NavItem({ to, label, path, end }) {
  return (
    <NavLink to={to} end={end} title={label} aria-label={label}>
      <svg viewBox="0 0 24 24">
        <path d={path} />
      </svg>
      <span className="nav-label">{label}</span>
    </NavLink>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState(
    document.documentElement.getAttribute("data-theme") || "light"
  );
  const next = theme === "dark" ? "light" : "dark";
  const flip = () => {
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("theme", next); } catch { /* ignore */ }
    setTheme(next);
  };
  return (
    <button className="theme-toggle" onClick={flip} title={`Switch to ${next} mode`} aria-label={`Switch to ${next} mode`}>
      <svg viewBox="0 0 24 24">
        {theme === "dark" ? (
          <path d="M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z" />
        ) : (
          <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
        )}
      </svg>
    </button>
  );
}

function App() {
  return (
    <BrowserRouter>
      <div className="app">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-left">
              <span className="brand-mark" />
              Finance
            </span>
            <ThemeToggle />
          </div>
          <nav className="nav">
            <NavItem to="/" end label="Overview" path={icon.home} />
            <NavItem to="/transactions" label="Transactions" path={icon.list} />
            <NavItem to="/budgets" label="Budgets" path={icon.pie} />
            <NavItem to="/investments" label="Investments" path={icon.trend} />
            <NavItem to="/net-worth" label="Net worth" path={icon.bank} />
            <NavItem to="/goals" label="Goals" path={icon.flag} />
            <NavItem to="/loans" label="Loans" path={icon.percent} />
            <NavItem to="/recurring" label="Recurring" path={icon.repeat} />
            <NavItem to="/reports" label="Reports" path={icon.chart} />
            <NavItem to="/import" label="Import" path={icon.upload} />
          </nav>
        </aside>

        <main className="content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/transactions" element={<Transactions />} />
            <Route path="/budgets" element={<Budgets />} />
            <Route path="/investments" element={<Investments />} />
            <Route path="/net-worth" element={<NetWorth />} />
            <Route path="/goals" element={<Goals />} />
            <Route path="/loans" element={<Loans />} />
            <Route path="/loans/:id" element={<LoanDetail />} />
            <Route path="/health" element={<Health />} />
            <Route path="/recurring" element={<Recurring />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/import" element={<DataImport />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

export default App;
