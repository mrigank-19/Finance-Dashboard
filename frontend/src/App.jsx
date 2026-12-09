import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, NavLink, useLocation } from "react-router-dom";
import { haptic } from "./motion.js";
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
import Settings from "./Settings.jsx";
import Confetti from "./Confetti.jsx";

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
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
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

const MORE_GROUPS = [
  { title: "Money", items: [["/goals", "Goals", "flag"]] },
  { title: "Wealth", items: [["/net-worth", "Net worth", "bank"], ["/loans", "Loans", "percent"]] },
  { title: "Tools", items: [["/recurring", "Recurring", "repeat"], ["/reports", "Reports", "chart"], ["/import", "Import", "upload"], ["/settings", "Settings", "gear"]] },
];
const MORE_PATHS = MORE_GROUPS.flatMap((g) => g.items.map((i) => i[0]));

// The phone's bottom bar: four places you use every day and a "More" sheet for the rest.
function MobileTabs() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const inMore = MORE_PATHS.some((p) => pathname.startsWith(p)) || pathname.startsWith("/health");
  const [startY, setStartY] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const tab = (to, label, path, end) => (
    <NavLink to={to} end={end} key={to} onClick={() => setOpen(false)}>
      <svg viewBox="0 0 24 24"><path d={path} /></svg>
      <span>{label}</span>
    </NavLink>
  );

  return (
    <>
      <nav className="tabbar" aria-label="Main">
        {tab("/", "Overview", icon.home, true)}
        {tab("/transactions", "Activity", icon.list)}
        {tab("/budgets", "Budgets", icon.pie)}
        {tab("/investments", "Invest", icon.trend)}
        <button type="button" className={inMore || open ? "active" : ""} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}>
          <svg viewBox="0 0 24 24"><path d={icon.more} strokeWidth="3.2" /></svg>
          <span>More</span>
        </button>
      </nav>
      {open && (
        <>
          <div className="sheet-backdrop" onClick={() => setOpen(false)} />
          <div className="sheet" role="dialog" aria-label="More"
               onTouchStart={(e) => setStartY(e.touches[0].clientY)}
               onTouchEnd={(e) => { if (startY !== null && e.changedTouches[0].clientY - startY > 70) setOpen(false); setStartY(null); }}>
            <div className="sheet-grab" />
            {MORE_GROUPS.map((g) => (
              <div className="sheet-group" key={g.title}>
                <h4>{g.title}</h4>
                {g.items.map(([to, label, key]) => (
                  <NavLink to={to} key={to} onClick={() => setOpen(false)}>
                    <svg viewBox="0 0 24 24"><path d={icon[key]} /></svg>
                    <span>{label}</span>
                  </NavLink>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

// One quiet tick under a finger for taps on navigation, tabs and main buttons.
function useTapFeedback() {
  useEffect(() => {
    const onClick = (e) => {
      if (e.target.closest && e.target.closest(".tabbar a, .tabbar button, .sheet a, .seg button, .btn-primary, .nav a")) haptic("tap");
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
}

function ThemeToggle() {
  const [theme, setTheme] = useState(
    document.documentElement.getAttribute("data-theme") || "light"
  );
  const next = theme === "dark" ? "light" : "dark";
  const flip = () => {
    document.documentElement.classList.add("theme-fade");
    setTimeout(() => document.documentElement.classList.remove("theme-fade"), 450);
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
  useTapFeedback();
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
            <span className="nav-group">Money</span>
            <NavItem to="/transactions" label="Transactions" path={icon.list} />
            <NavItem to="/budgets" label="Budgets" path={icon.pie} />
            <NavItem to="/goals" label="Goals" path={icon.flag} />
            <span className="nav-group">Wealth</span>
            <NavItem to="/investments" label="Investments" path={icon.trend} />
            <NavItem to="/net-worth" label="Net worth" path={icon.bank} />
            <NavItem to="/loans" label="Loans" path={icon.percent} />
            <span className="nav-group">Tools</span>
            <NavItem to="/recurring" label="Recurring" path={icon.repeat} />
            <NavItem to="/reports" label="Reports" path={icon.chart} />
            <NavItem to="/import" label="Import" path={icon.upload} />
            <NavItem to="/settings" label="Settings" path={icon.gear} />
          </nav>
        </aside>

        <MobileTabs />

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
            <Route path="/settings" element={<Settings />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/import" element={<DataImport />} />
          </Routes>
        </main>
        <Confetti />
      </div>
    </BrowserRouter>
  );
}

export default App;
