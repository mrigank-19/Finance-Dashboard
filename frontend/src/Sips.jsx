import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { API_BASE, inr, daysLabel, shortDate, fullDate } from "./api";
import Modal from "./Modal";
import CountUp from "./CountUp.jsx";

import Loading from "./Loading.jsx";
const call = (url, method, body) =>
  fetch(`${API_BASE}${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }).then((res) => res.json());

const ordinal = (n) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

function Flame({ n }) {
  return (
    <span className="streak" title={`${n} month${n === 1 ? "" : "s"} in a row`}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3c.5 3.2 4.5 5.4 4.5 10a4.5 4.5 0 11-9 0c0-2.2 1.2-3.6 2.4-4.8.1 1.6.9 2.6 1.9 3C11.8 8.6 11.2 5.8 12 3z" />
      </svg>
      <b className="num">{n}</b>
    </span>
  );
}

function statusPill(s) {
  switch (s.status) {
    case "paid": return <span className="pill good">Paid this month</span>;
    case "upcoming": return <span className="pill info">Due {daysLabel(s.days_to_next)}</span>;
    case "due": return <span className="pill warn">Due now</span>;
    case "missed": return <span className="pill bad">Missed this month</span>;
    case "on_schedule": return <span className="pill info">On schedule</span>;
    case "not_started": return <span className="pill info">Starts {shortDate(s.next_due)}</span>;
    default: return <span className="chip">Stopped</span>;
  }
}

function SipForm({ initial, funds, onClose, onSaved }) {
  const editing = Boolean(initial.sip_id);
  const [f, setF] = useState({
    fund_name: initial.fund_name || "",
    platform: initial.platform || "",
    amount: initial.amount ? String(initial.amount) : "",
    day_of_month: initial.day_of_month ? String(initial.day_of_month) : "",
    start_date: initial.start_date || "",
    match_text: initial.match_text || "",
    active: initial.active !== false,
  });
  const [error, setError] = useState("");
  const change = (e) => setF({ ...f, [e.target.name]: e.target.value });
  const valid = f.fund_name.trim() && Number(f.amount) > 0 && Number(f.day_of_month) >= 1 && Number(f.day_of_month) <= 31 && f.start_date;

  const save = () =>
    call(editing ? `/sips/${initial.sip_id}` : "/sips", editing ? "PUT" : "POST", {
      fund_name: f.fund_name, platform: f.platform || null, amount: Number(f.amount), day_of_month: Number(f.day_of_month),
      start_date: f.start_date, match_text: f.match_text || null, active: f.active,
    }).then((json) => (json.status === "success" ? onSaved() : setError(json.message || "Could not save.")))
      .catch(() => setError("Could not reach the backend."));

  return (
    <Modal onClose={onClose}>
      <h2>{editing ? initial.fund_name : "Add a SIP"}</h2>
      <p className="small muted" style={{ marginBottom: 14 }}>A SIP is a fixed amount you invest in a fund every month.</p>
      <div className="stack" style={{ gap: 12 }}>
        <label className="field">
          <span>Fund</span>
          <input className="input" name="fund_name" list="fund-names" maxLength={60} autoFocus placeholder="e.g. Parag Parikh Flexi Cap" value={f.fund_name} onChange={change} />
          <datalist id="fund-names">{funds.map((n) => <option key={n} value={n} />)}</datalist>
        </label>
        <div className="field-row">
          <label className="field"><span>Amount a month (₹)</span><input className="input" type="number" name="amount" min="1" step="100" value={f.amount} onChange={change} /></label>
          <label className="field"><span>Day of the month</span><input className="input" type="number" name="day_of_month" min="1" max="31" value={f.day_of_month} onChange={change} /></label>
        </div>
        <div className="field-row">
          <label className="field"><span>Started on</span><input className="input" type="date" name="start_date" value={f.start_date} onChange={change} /></label>
          <label className="field"><span>Platform (optional)</span><input className="input" name="platform" maxLength={40} placeholder="e.g. Groww" value={f.platform} onChange={change} /></label>
        </div>
        <label className="field">
          <span>Text on the bank statement (optional)</span>
          <input className="input" name="match_text" maxLength={40} placeholder="e.g. ICCL or Groww" value={f.match_text} onChange={change} />
        </label>
        <p className="small muted" style={{ marginTop: -4 }}>
          With this, each month&apos;s payment is checked against your bank statements, so you get a streak and the real amount invested.
          A payment counts when its description has this text and the amount is within 5%.
        </p>
        {editing && (
          <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Still running (untick if you stopped it)</label>
        )}
      </div>
      {error && <p className="neg" style={{ marginTop: 12, fontWeight: 600 }}>{error}</p>}
      <div className="btn-row" style={{ justifyContent: "space-between" }}>
        <span>{editing && <button className="btn btn-ghost btn-danger" onClick={() => call(`/sips/${initial.sip_id}`, "DELETE").then(onSaved)}>Remove</button>}</span>
        <span className="btn-row">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={!valid}>{editing ? "Save" : "Add SIP"}</button>
        </span>
      </div>
    </Modal>
  );
}

function Sips({ tabs }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [form, setForm] = useState(null);

  const load = useCallback(() => {
    fetch(`${API_BASE}/sips`)
      .then((res) => {
        if (!res.ok) throw new Error("bad response");
        return res.json();
      })
      .then((json) => {
        setData(json);
        setError(false);
      })
      .catch(() => setError(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <div className="card empty">
        <h3>Couldn&apos;t load your SIPs</h3>
        <p>Make sure the backend is running, then refresh.</p>
      </div>
    );
  }
  if (!data) return <Loading label="Matching your SIP payments" />;

  const openAdd = (preset = {}) => {
    const today = new Date().toISOString().slice(0, 10);
    setForm({ start_date: today, ...preset });
  };
  const { summary, sips, suggestions } = data;
  const soon = sips.filter((s) => s.active && s.days_to_next !== null).sort((a, b) => a.days_to_next - b.days_to_next)[0];

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Investments</h1>
        {data.ready && <button className="btn btn-primary" onClick={() => openAdd()}>+ Add SIP</button>}
      </div>
      {tabs}

      {!data.ready && (
        <div className="card empty">
          <h3>One quick step</h3>
          <p>Run <b>backend/db/migration_stage12.sql</b> in MySQL Workbench, restart the backend and refresh. Then you can track your SIPs here.</p>
        </div>
      )}

      {data.ready && summary && (
        <div className="card">
          <div className="card-title"><span>Your SIPs</span><span className="small muted" style={{ textTransform: "none", letterSpacing: 0 }}>as of {fullDate(summary.as_of)}</span></div>
          <div className="big num"><CountUp value={summary.monthly} /></div>
          <p className="small muted" style={{ marginTop: 6 }}>
            going into {summary.active} SIP{summary.active === 1 ? "" : "s"} each month · {inr(summary.yearly)} a year
          </p>
          <div className="stats">
            <div><span>Paid this month</span><b className="num">{summary.verified ? `${summary.paid_this_month} of ${summary.verified}` : "—"}</b>
              {summary.verified === 0 && <small className="muted" style={{ display: "block" }}>add bank text to check</small>}</div>
            <div><span>Best streak</span><b className="num">{summary.verified ? <Flame n={summary.best_streak} /> : "—"}</b></div>
            <div><span>Next payment</span><b>{soon ? `${soon.fund_name.length > 18 ? `${soon.fund_name.slice(0, 17)}…` : soon.fund_name}` : "—"}</b>
              {soon && <small className="muted" style={{ display: "block" }}>{daysLabel(soon.days_to_next)}</small>}</div>
          </div>
        </div>
      )}

      {data.ready && suggestions.length > 0 && (
        <div className="card">
          <div className="card-title">Looks like you already have SIPs</div>
          <p className="small muted" style={{ marginBottom: 10 }}>We found monthly payments in your bank statements that look like investments.</p>
          <div className="sug-list">
            {suggestions.map((s) => (
              <div className="sug" key={`${s.match_text}-${s.amount}`}>
                <span>{s.match_text} · {ordinal(s.day_of_month)} of each month <small className="muted">· {s.occurrences} payments</small></span>
                <span className="btn-row"><b className="num">{inr(s.amount)}</b>
                  <button className="btn" onClick={() => openAdd({ amount: s.amount, day_of_month: s.day_of_month, start_date: s.start_date, match_text: s.match_text })}>Track it</button></span>
              </div>
            ))}
          </div>
        </div>
      )}

      {data.ready && sips.length === 0 && suggestions.length === 0 && (
        <div className="card empty">
          <h3>No SIPs yet</h3>
          <p style={{ marginBottom: 14 }}>Add the funds you invest in every month and see what&apos;s due, what&apos;s paid and how long your streak is.</p>
          <button className="btn btn-primary" onClick={() => openAdd()}>Add your first SIP</button>
        </div>
      )}

      {sips.length > 0 && (
        <div className="sip-list">
          {sips.map((s) => (
            <button className={`sip ${s.active ? "" : "stopped"}`} key={s.sip_id} onClick={() => setForm(s)}>
              <div className="sip-top">
                <span className="sip-badge" aria-hidden="true">{s.fund_name.charAt(0).toUpperCase()}</span>
                <div className="main">
                  <div className="title">{s.fund_name}</div>
                  <div className="sub">{s.platform ? `${s.platform} · ` : ""}{inr(s.amount)} on the {ordinal(s.day_of_month)}</div>
                </div>
                <div className="sip-right">
                  {s.streak > 0 && <Flame n={s.streak} />}
                  {statusPill(s)}
                </div>
              </div>
              <div className="sip-foot small">
                <span className="muted">
                  {inr(s.invested)} invested{s.invested_estimated ? " (estimate by the calendar)" : ` over ${s.paid_count} payment${s.paid_count === 1 ? "" : "s"}`}
                </span>
                {s.holding && (
                  <span className="muted">
                    Now worth {inr(s.holding.value)}
                    {s.holding.pl_pct !== null && <b className={s.holding.pl_pct >= 0 ? "pos" : "neg"}> {s.holding.pl_pct >= 0 ? "+" : "−"}{Math.abs(s.holding.pl_pct)}%</b>}
                  </span>
                )}
                {s.missed_months.length > 0 && <span className="neg">Missed: {s.missed_months.join(", ")}</span>}
              </div>
            </button>
          ))}
        </div>
      )}

      {data.ready && sips.length > 0 && (
        <p className="small muted">
          Want your fund value here? Import your holdings on the <Link to="/import" style={{ textDecoration: "underline" }}>Import page</Link> and use the same fund name.
        </p>
      )}

      {form && <SipForm initial={form} funds={data.fund_names} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />}
    </div>
  );
}

export default Sips;
