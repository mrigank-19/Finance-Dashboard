import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { API_BASE, inr, fullDate, shortDate, pctLabel, monthYear } from "./api";
import AccountForm from "./AccountForm.jsx";
import TrendChart from "./TrendChart";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
const COLORS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];
const RANGES = [
  { key: 30, label: "1M" },
  { key: 90, label: "3M" },
  { key: 180, label: "6M" },
  { key: 0, label: "All" },
];

function maturityText(days) {
  if (days === null) return "";
  if (days < 0) return `matured ${-days} days ago`;
  if (days === 0) return "matures today";
  return `matures in ${days} day${days === 1 ? "" : "s"}`;
}

function NetWorth() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [range, setRange] = useState(0);
  const [form, setForm] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    fetch(`${API_BASE}/networth`)
      .then((res) => {
        if (!res.ok) throw new Error("bad response");
        return res.json();
      })
      .then((json) => {
        setData(json);
        setError(false);
      })
      .catch(() => setError(true));
  }, [reloadKey]);

  const points = useMemo(() => {
    if (!data) return [];
    if (range === 0 || data.history.length === 0) return data.history;
    const last = new Date(data.history[data.history.length - 1].date).getTime();
    const cutoff = last - range * 86400000;
    return data.history.filter((p) => new Date(p.date).getTime() >= cutoff);
  }, [data, range]);

  if (error) {
    return (
      <div className="card empty">
        <h3>Can&apos;t reach the backend</h3>
        <p>Make sure the FastAPI server is running on port 8000, then refresh.</p>
      </div>
    );
  }
  if (!data) return <Loading label="Adding up everything you own" />;

  const { net_worth: nw, change_30d: change, breakdown, groups } = data;
  const reload = () => setReloadKey((k) => k + 1);

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Net worth</h1>
        <button className="btn btn-primary" onClick={() => setForm({})}>+ Add account</button>
      </div>

      <div className="card">
        <div className="card-title">
          <span>Total net worth</span>
          {change && (
            <span className={`pill ${change.amount >= 0 ? "good" : "bad"}`}>
              {change.amount >= 0 ? "▲" : "▼"} {inr(Math.abs(change.amount))}
              {change.pct !== null ? ` · ${pctLabel(Math.abs(change.pct))}` : ""} since {shortDate(change.since)}
            </span>
          )}
        </div>
        <div className="big num"><CountUp value={nw.total} /></div>
        <p className="small muted" style={{ marginTop: 6 }}>
          Cash and deposits {inr(nw.cash)} · Investments {inr(nw.investments)}
          {nw.liabilities > 0 && <> · Debt −{inr(nw.liabilities)}</>}
        </p>

        {data.history.length >= 2 ? (
          <>
            <div className="seg" style={{ marginTop: 16 }}>
              {RANGES.map((r) => (
                <button key={r.key} className={range === r.key ? "on" : ""} onClick={() => setRange(r.key)}>{r.label}</button>
              ))}
            </div>
            <TrendChart points={points} />
          </>
        ) : (
          <p className="small muted" style={{ marginTop: 14 }}>
            The trend line appears once you have two snapshots. One is saved each time you import a file or change an account here.
          </p>
        )}
      </div>

      {breakdown.length > 0 && (
        <div className="card">
          <div className="card-title">Where it sits</div>
          <div className="split-bar" style={{ marginTop: 4 }}>
            {breakdown.map((b, i) => (
              <i key={b.type} style={{ width: `${b.pct}%`, background: COLORS[i % COLORS.length] }} title={`${b.label} ${b.pct}%`} />
            ))}
          </div>
          <div className="alloc-legend wide">
            {breakdown.map((b, i) => (
              <div className="alloc-row" key={b.type}>
                <span><i className="dot" style={{ background: COLORS[i % COLORS.length] }} />{b.label}</span>
                <span><b className="num">{inr(b.value)}</b> <span className="muted small">· {b.pct}%</span></span>
              </div>
            ))}
          </div>
        </div>
      )}

      {groups.map((g) => (
        <div className="card" key={g.title}>
          <div className="card-title">
            <span>{g.title}</span>
            <span className="num" style={{ textTransform: "none", letterSpacing: 0 }}>{inr(g.total)}</span>
          </div>
          <div className="rows">
            {g.accounts.map((a) => {
              const detail =
                a.account_type === "fd"
                  ? [a.interest_rate !== null ? `${a.interest_rate}%` : null, a.maturity_date ? `${maturityText(a.days_to_maturity)} (${fullDate(a.maturity_date)})` : null]
                      .filter(Boolean)
                      .join(" · ")
                  : "";
              const body = (
                <>
                  <div className="main">
                    <div className="title">{a.account_name}</div>
                    <div className="sub">
                      {a.type_label}
                      {detail && ` · ${detail}`} · {a.origin}
                    </div>
                  </div>
                  <div className="amt num">{a.balance_known ? inr(a.balance) : "—"}</div>
                </>
              );
              return a.editable ? (
                <button className="row row-btn" key={a.account_id} onClick={() => setForm(a)}>{body}</button>
              ) : (
                <div className="row" key={a.account_id ?? a.account_name} title="Updates when you import a new file">{body}</div>
              );
            })}
          </div>
        </div>
      ))}

      {data.loans.length > 0 && (
        <div className="card">
          <div className="card-title">
            <span>Loans <Link to="/loans" style={{ marginLeft: 8 }}>Details</Link></span>
            <span className="num neg" style={{ textTransform: "none", letterSpacing: 0 }}>−{inr(nw.loan_debt ?? nw.liabilities)}</span>
          </div>
          <div className="rows">
            {data.loans.map((l) => (
              <Link className="row" key={l.loan_id} to={`/loans/${l.loan_id}`}>
                <div className="main">
                  <div className="title">{l.name}</div>
                  <div className="sub">{l.lender ? `${l.lender} · ` : ""}{l.annual_rate}% · EMI {inr(l.emi)} · ends {monthYear(l.end_date)}</div>
                </div>
                <div className="amt num neg">−{inr(l.outstanding)}</div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {nw.card_debt > 0 && (
        <div className="card">
          <div className="card-title">
            <span>Credit cards <Link to="/loans?tab=cards" style={{ marginLeft: 8 }}>Details</Link></span>
            <span className="num neg" style={{ textTransform: "none", letterSpacing: 0 }}>−{inr(nw.card_debt)}</span>
          </div>
        </div>
      )}

      {form && (
        <AccountForm
          initial={form.account_id ? form : null}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

export default NetWorth;
