import { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { API_BASE, inr, inrExact, fullDate, monthYear, monthsLabel } from "./api";
import LoanForm from "./LoanForm";
import ProgressBar from "./ProgressBar";
import { BalanceChart, YearBars } from "./LoanChart";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
const TABS = [
  { key: "overview", label: "Overview" },
  { key: "faster", label: "Pay it off faster" },
  { key: "schedule", label: "Schedule" },
];

// ---------------------------------------------------------------- optimizer
function Optimizer({ loanId }) {
  const [extra, setExtra] = useState(null); // null until the first answer sets the suggested value
  const [lump, setLump] = useState(0);
  const [res, setRes] = useState(null);
  const [failed, setFailed] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    let cancelled = false;
    const wait = first.current ? 0 : 160; // slider drags are debounced
    const timer = setTimeout(() => {
      fetch(`${API_BASE}/loans/${loanId}/optimize?extra=${extra ?? 0}&lump=${lump}`)
        .then((r) => {
          if (!r.ok) throw new Error("bad response");
          return r.json();
        })
        .then((json) => {
          if (cancelled) return;
          first.current = false;
          setRes(json);
          setFailed(false);
          if (extra === null) setExtra(json.suggested_extra);
        })
        .catch(() => !cancelled && setFailed(true));
    }, wait);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [loanId, extra, lump]);

  if (failed) return <div className="card empty"><h3>Couldn&apos;t run the numbers</h3><p>Check that the backend is running.</p></div>;
  if (!res) return <Loading label="Reading your loan" />;
  if (res.closed) return <div className="card empty"><h3>This loan is already paid off</h3></div>;

  const { current, optimized, saved, spare } = res;
  const changed = res.extra > 0 || res.lump > 0;
  const shownExtra = extra ?? 0;

  return (
    <div className="stack">
      <div className="card">
        <div className="card-title">Pay a little more</div>
        {spare.surplus !== null ? (
          <p className="small muted" style={{ marginBottom: 14 }}>
            Over the last {spare.months} full month{spare.months === 1 ? "" : "s"} you earned about <b className="num">{inr(spare.avg_income)}</b> and
            spent <b className="num">{inr(spare.avg_spend)}</b> a month, which leaves{" "}
            <b className={`num ${spare.surplus >= 0 ? "pos" : "neg"}`}>{spare.surplus >= 0 ? inr(spare.surplus) : `−${inr(-spare.surplus)}`}</b> spare.
            {spare.suggested_extra > 0 && (
              <> Using half of it, <b className="num">{inr(spare.suggested_extra)}</b> a month, keeps a cushion.{" "}
                {shownExtra !== spare.suggested_extra && (
                  <button className="link-btn" onClick={() => setExtra(spare.suggested_extra)}>Use this</button>
                )}
              </>
            )}
          </p>
        ) : (
          <p className="small muted" style={{ marginBottom: 14 }}>Import a few months of statements to see how much spare money you have.</p>
        )}

        <div className="slider-block">
          <div className="slider-head">
            <span>Extra every month</span>
            <b className="num">+{inr(shownExtra)}</b>
          </div>
          <input className="slider" type="range" min="0" max={res.max_extra} step="500" value={shownExtra}
                 onChange={(e) => setExtra(Number(e.target.value))} aria-label="Extra amount each month" />
          <div className="slider-scale small muted"><span>₹0</span><span>{inr(res.max_extra)}</span></div>
        </div>

        <div className="slider-block">
          <div className="slider-head">
            <span>One-time prepayment today</span>
            <b className="num">{inr(lump)}</b>
          </div>
          <input className="slider" type="range" min="0" max={res.max_lump} step="1000" value={lump}
                 onChange={(e) => setLump(Number(e.target.value))} aria-label="One-time prepayment" />
          <div className="slider-scale small muted"><span>₹0</span><span>{inr(res.max_lump)}</span></div>
        </div>
      </div>

      <div className="grid-4 loan-stats">
        <div className="card save-card">
          <div className="card-title">Interest saved</div>
          <div className={`big num ${saved.interest > 0 ? "pos" : ""}`}><CountUp value={saved.interest} /></div>
          {saved.pct > 0 && <p className="small muted">{saved.pct}% of the interest you still owe</p>}
        </div>
        <div className="card save-card">
          <div className="card-title">Time saved</div>
          <div className={`big ${saved.months > 0 ? "pos" : ""}`}>{saved.months > 0 ? monthsLabel(saved.months) : "None"}</div>
        </div>
        <div className="card save-card">
          <div className="card-title">Debt-free by</div>
          <div className="big">{optimized.months === 0 ? "Now" : monthYear(optimized.end_date)}</div>
          {changed && <p className="small muted">instead of {monthYear(current.end_date)}</p>}
        </div>
      </div>

      <div className="card">
        <div className="card-title">What you still owe</div>
        <BalanceChart curve={res.curve} showOptimized={changed} />
        <div className="legend small muted" style={{ marginTop: 8 }}>
          <span><i className="dot" style={{ background: "var(--muted)" }} />Today&apos;s plan</span>
          {changed && <span><i className="dot" style={{ background: "var(--accent)" }} />With the extra payments</span>}
        </div>
        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table className="txns compact">
            <thead>
              <tr><th></th><th className="r">EMI</th><th className="r">Months</th><th className="r">Interest</th></tr>
            </thead>
            <tbody>
              <tr>
                <td>Today&apos;s plan</td>
                <td className="r num">{inr(current.emi)}</td>
                <td className="r num">{current.months}</td>
                <td className="r num">{inr(current.total_interest)}</td>
              </tr>
              <tr>
                <td><b>Faster plan</b></td>
                <td className="r num"><b>{inr(optimized.emi)}</b></td>
                <td className="r num"><b>{optimized.months}</b></td>
                <td className="r num"><b>{inr(optimized.total_interest)}</b></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-title">What each extra amount does</div>
        <p className="small muted" style={{ marginBottom: 8 }}>Tap a row to try it on the slider.</p>
        <div className="table-wrap">
          <table className="txns compact">
            <thead>
              <tr><th>Extra a month</th><th className="r">Time saved</th><th className="r">Interest saved</th></tr>
            </thead>
            <tbody>
              {res.sensitivity.map((s) => (
                <tr key={s.extra} className={`pick ${s.extra === shownExtra ? "on" : ""}`} onClick={() => setExtra(s.extra)}>
                  <td className="num">{s.extra === 0 ? "No extra" : `+${inr(s.extra)}`}</td>
                  <td className="r num">{s.months_saved > 0 ? monthsLabel(s.months_saved) : "—"}</td>
                  <td className="r num">{s.interest_saved > 0 ? inr(s.interest_saved) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="insights">
        {res.notes.map((n) => (
          <div className="insight" key={n}><i className="dot info" /><span>{n}</span></div>
        ))}
        <p className="small muted" style={{ padding: "0 4px" }}>
          Estimates assume monthly interest on the reducing balance and that the extra money goes straight to the principal. Your lender&apos;s figures may differ slightly.
        </p>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- overview
function Overview({ loan, years }) {
  const total = loan.principal_paid + loan.interest_paid;
  return (
    <div className="stack">
      <div className="card">
        <div className="card-title"><span>Repaid so far</span><span className="num" style={{ textTransform: "none", letterSpacing: 0 }}>{loan.progress_pct}%</span></div>
        <ProgressBar pct={loan.progress_pct} status="ok" />
        <div className="stats" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
          <div><span>Principal paid</span><b className="num">{inr(loan.principal_paid)}</b></div>
          <div><span>Interest paid</span><b className="num">{inr(loan.interest_paid)}</b></div>
          <div><span>EMIs paid</span><b className="num">{loan.paid_emis} of {loan.total_emis}</b></div>
          <div><span>Next EMI</span><b>{loan.next_due ? fullDate(loan.next_due) : "—"}</b></div>
        </div>
        {total > 0 && (
          <p className="small muted" style={{ marginTop: 14 }}>
            Of the {inr(total)} you have paid, {inr(loan.interest_paid)} ({Math.round((loan.interest_paid / total) * 100)}%) went to interest.
          </p>
        )}
      </div>

      <div className="card">
        <div className="card-title">Each year&apos;s payments</div>
        <YearBars years={years} />
        <div className="legend small muted" style={{ marginTop: 8 }}>
          <span><i className="dot" style={{ background: "var(--c3)" }} />Principal</span>
          <span><i className="dot" style={{ background: "var(--c4)" }} />Interest</span>
          <span>Faded = still to come</span>
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>
          Early EMIs are mostly interest; the share going to principal grows every month. That is why paying extra early saves the most.
        </p>
      </div>

      {(loan.tenure_note || loan.emi_merchant) && (
        <div className="insights">
          {loan.tenure_note && <div className="insight"><i className="dot info" /><span>{loan.tenure_note}</span></div>}
          {loan.emi_merchant && (
            <div className="insight">
              <i className="dot info" />
              <span>
                {loan.last_payment_seen
                  ? `Last EMI seen in your statement: ${fullDate(loan.last_payment_seen)} (${loan.emi_merchant}).`
                  : `No payment to "${loan.emi_merchant}" found in your statement yet.`}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------- schedule
function Schedule({ rows }) {
  const nextIndex = rows.findIndex((r) => !r.paid);
  return (
    <div className="card">
      <div className="table-wrap">
        <table className="txns schedule">
          <thead>
            <tr>
              <th>#</th><th>Due</th><th className="r hide-sm">EMI</th><th className="r">Principal</th><th className="r">Interest</th><th className="r">Balance</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.n} className={`${r.paid ? "past" : ""} ${i === nextIndex ? "next" : ""}`}>
                <td className="num">{r.n}</td>
                <td>{fullDate(r.date)}{i === nextIndex && <span className="badge">next</span>}</td>
                <td className="r num hide-sm">{inrExact(r.emi)}</td>
                <td className="r num">{inr(r.principal)}</td>
                <td className="r num">{inr(r.interest)}</td>
                <td className="r num">{inr(r.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- page
function LoanDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading"); // loading | ok | missing | error
  const [tab, setTab] = useState("overview");
  const [editing, setEditing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/loans/${id}`)
      .then((res) => {
        if (res.status === 404) {
          if (!cancelled) setState("missing");
          return null;
        }
        if (!res.ok) throw new Error("bad response");
        return res.json();
      })
      .then((json) => {
        if (cancelled || !json) return;
        setData(json);
        setState("ok");
      })
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
    };
  }, [id, reloadKey]);

  if (state === "error") {
    return <div className="card empty"><h3>Can&apos;t reach the backend</h3><p>Make sure the FastAPI server is running on port 8000, then refresh.</p></div>;
  }
  if (state === "missing") {
    return <div className="card empty"><h3>Loan not found</h3><p><Link to="/loans" style={{ color: "var(--accent)", fontWeight: 600 }}>Back to loans</Link></p></div>;
  }
  if (state === "loading" || !data) return <Loading label="Reading your loan" />;

  const { loan } = data;
  const tabs = loan.closed ? TABS.filter((t) => t.key !== "faster") : TABS;
  const active = tabs.some((t) => t.key === tab) ? tab : "overview";

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <Link to="/loans" className="small muted">‹ All loans</Link>
          <h1>{loan.name}</h1>
          <p className="small muted">
            {loan.lender ? `${loan.lender} · ` : ""}{loan.annual_rate}% a year · EMI {inr(loan.emi)} · started {monthYear(loan.start_date)}
          </p>
        </div>
        <button className="btn" onClick={() => setEditing(true)}>Edit</button>
      </div>

      <div className="card">
        <div className="card-title">{loan.closed ? "Paid off" : "Still owed"}</div>
        <div className="big num"><CountUp value={loan.outstanding} /></div>
        <p className="small muted" style={{ marginTop: 6 }}>
          {loan.closed
            ? `All ${loan.total_emis} EMIs done. Final EMI was ${fullDate(loan.end_date)}.`
            : `${loan.remaining_emis} EMIs to go · ${inr(loan.interest_remaining)} of interest still to pay · ends ${monthYear(loan.end_date)}`}
        </p>
      </div>

      <div className="seg" style={{ alignSelf: "flex-start" }}>
        {tabs.map((t) => (
          <button key={t.key} className={active === t.key ? "on" : ""} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>

      {active === "overview" && <Overview loan={loan} years={data.years} />}
      {active === "faster" && <Optimizer loanId={loan.loan_id} key={`${loan.loan_id}-${reloadKey}`} />}
      {active === "schedule" && <Schedule rows={data.schedule} />}

      {editing && (
        <LoanForm
          initial={loan}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setReloadKey((k) => k + 1);
          }}
          onDeleted={() => navigate("/loans")}
        />
      )}
    </div>
  );
}

export default LoanDetail;
