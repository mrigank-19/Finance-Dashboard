import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { API_BASE, inr, fullDate, shortDate, pctLabel, monthYear } from "./api";
import Modal from "./Modal";
import TrendChart from "./TrendChart";

const COLORS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];
const RANGES = [
  { key: 30, label: "1M" },
  { key: 90, label: "3M" },
  { key: 180, label: "6M" },
  { key: 0, label: "All" },
];
const emptyForm = { mode: "add", account_id: null, account_type: "cash", account_name: "", balance: "", interest_rate: "", maturity_date: "", error: "" };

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
  if (!data) return <p className="muted">Loading…</p>;

  const { net_worth: nw, change_30d: change, breakdown, groups } = data;
  const reload = () => setReloadKey((k) => k + 1);

  const openEdit = (a) =>
    setForm({
      mode: "edit",
      account_id: a.account_id,
      account_type: a.account_type,
      account_name: a.account_name,
      balance: String(a.balance),
      interest_rate: a.interest_rate !== null ? String(a.interest_rate) : "",
      maturity_date: a.maturity_date || "",
      error: "",
    });

  const change_ = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const valid = form && form.account_name.trim() !== "" && form.balance !== "" && Number(form.balance) >= 0;

  const save = () => {
    const isEdit = form.mode === "edit";
    const body = {
      account_name: form.account_name.trim(),
      account_type: isEdit ? null : form.account_type,
      balance: Number(form.balance),
      interest_rate: form.account_type === "fd" && form.interest_rate !== "" ? Number(form.interest_rate) : null,
      maturity_date: form.account_type === "fd" && form.maturity_date ? form.maturity_date : null,
    };
    fetch(isEdit ? `${API_BASE}/accounts/${form.account_id}` : `${API_BASE}/accounts/manual`, {
      method: isEdit ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
      .then((res) => res.json())
      .then((json) => {
        if (json.status === "success") {
          setForm(null);
          reload();
        } else {
          setForm({ ...form, error: json.message || "Could not save." });
        }
      })
      .catch(() => setForm({ ...form, error: "Could not reach the backend." }));
  };

  const remove = () => {
    fetch(`${API_BASE}/accounts/${form.account_id}`, { method: "DELETE" })
      .then((res) => res.json())
      .then((json) => {
        if (json.status === "success") {
          setForm(null);
          reload();
        } else {
          setForm({ ...form, error: json.message });
        }
      });
  };

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Net worth</h1>
        <button className="btn btn-primary" onClick={() => setForm({ ...emptyForm })}>+ Add account</button>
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
        <div className="big num">{inr(nw.total)}</div>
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
                      {detail && ` · ${detail}`} · {a.editable ? "Added by you" : "Imported"}
                    </div>
                  </div>
                  <div className="amt num">{a.balance_known ? inr(a.balance) : "—"}</div>
                </>
              );
              return a.editable ? (
                <button className="row row-btn" key={a.account_id} onClick={() => openEdit(a)}>{body}</button>
              ) : (
                <div className="row" key={a.account_id} title="Updates when you import a new file">{body}</div>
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
        <Modal onClose={() => setForm(null)}>
          <h2>{form.mode === "add" ? "Add account" : form.account_name}</h2>
          <p className="small muted" style={{ marginBottom: 16 }}>
            For money that isn&apos;t in an imported statement. You keep the balance up to date yourself.
          </p>
          <div className="stack" style={{ gap: 12 }}>
            {form.mode === "add" && (
              <label className="field">
                <span>Type</span>
                <select className="input" name="account_type" value={form.account_type} onChange={change_}>
                  <option value="cash">Cash</option>
                  <option value="fd">Fixed deposit</option>
                </select>
              </label>
            )}
            <div className="field-row">
              <label className="field">
                <span>Name</span>
                <input className="input" name="account_name" maxLength={30} placeholder={form.account_type === "fd" ? "e.g. SBI FD" : "e.g. Wallet"} value={form.account_name} onChange={change_} />
              </label>
              <label className="field">
                <span>{form.account_type === "fd" ? "Current value (₹)" : "Balance (₹)"}</span>
                <input className="input" type="number" name="balance" min="0" step="0.01" value={form.balance} onChange={change_} />
              </label>
            </div>
            {form.account_type === "fd" && (
              <div className="field-row">
                <label className="field">
                  <span>Interest rate (% a year, optional)</span>
                  <input className="input" type="number" name="interest_rate" min="0" max="100" step="0.01" value={form.interest_rate} onChange={change_} />
                </label>
                <label className="field">
                  <span>Matures on (optional)</span>
                  <input className="input" type="date" name="maturity_date" value={form.maturity_date} onChange={change_} />
                </label>
              </div>
            )}
          </div>
          {form.error && <p className="neg" style={{ marginTop: 12, fontWeight: 600 }}>{form.error}</p>}
          <div className="btn-row" style={{ justifyContent: "space-between" }}>
            <span>{form.mode === "edit" && <button className="btn btn-ghost btn-danger" onClick={remove}>Remove</button>}</span>
            <span className="btn-row">
              <button className="btn" onClick={() => setForm(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={save} disabled={!valid}>{form.mode === "add" ? "Add" : "Save"}</button>
            </span>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default NetWorth;
