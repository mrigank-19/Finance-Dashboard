import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { API_BASE, inr, monthYear } from "./api";
import LoanForm from "./LoanForm";
import ProgressBar from "./ProgressBar";
import Cards from "./Cards";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
function LoanList({ tabs }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [form, setForm] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    fetch(`${API_BASE}/loans`)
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

  if (error) {
    return (
      <div className="card empty">
        <h3>Can&apos;t reach the backend</h3>
        <p>Make sure the FastAPI server is running on port 8000, then refresh.</p>
      </div>
    );
  }
  if (!data) return <Loading label="Adding up your loans" />;

  if (!data.ready) {
    return (
      <div className="card empty">
        <h3>One setup step left</h3>
        <p>Run <b>backend/db/migration_stage6.sql</b> in MySQL Workbench, then refresh this page.</p>
      </div>
    );
  }

  const { loans, totals, candidates } = data;
  const active = loans.filter((l) => !l.closed);
  const closed = loans.filter((l) => l.closed);
  const reload = () => setReloadKey((k) => k + 1);
  const done = () => {
    setForm(null);
    reload();
  };
  const track = (c) =>
    setForm({ name: c.merchant, emi: c.amount, start_date: c.first_date, emi_merchant: c.merchant });

  const card = (l) => (
    <Link to={`/loans/${l.loan_id}`} className="loan-card" key={l.loan_id}>
      <div className="loan-top">
        <div className="main">
          <div className="title">{l.name}</div>
          <div className="sub">
            {l.lender ? `${l.lender} · ` : ""}{l.annual_rate}% · EMI {inr(l.emi)}
          </div>
        </div>
        <div className="amt num">
          {l.closed ? <span className="pill good">Paid off</span> : inr(l.outstanding)}
          {!l.closed && <small className="muted">still owed</small>}
        </div>
      </div>
      <ProgressBar pct={l.closed ? 100 : l.progress_pct} status="ok" small />
      <div className="loan-foot small muted">
        <span>{l.paid_emis} of {l.total_emis} EMIs paid</span>
        <span>{l.closed ? `Ended ${monthYear(l.end_date)}` : `Ends ${monthYear(l.end_date)}`}</span>
      </div>
    </Link>
  );

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Loans</h1>
        <button className="btn btn-primary" onClick={() => setForm({})}>+ Add loan</button>
      </div>
      {tabs}

      {totals.count > 0 && (
        <div className="grid-4 loan-stats">
          <div className="card">
            <div className="card-title">Still owed</div>
            <div className="big num"><CountUp value={totals.outstanding} /></div>
          </div>
          <div className="card">
            <div className="card-title">Monthly EMIs</div>
            <div className="big num"><CountUp value={totals.monthly_emi} /></div>
          </div>
          <div className="card">
            <div className="card-title">Interest still to pay</div>
            <div className="big num"><CountUp value={totals.interest_remaining} /></div>
          </div>
          <div className="card">
            <div className="card-title">Debt-free by</div>
            <div className="big">{monthYear(totals.debt_free)}</div>
          </div>
        </div>
      )}

      {candidates.length > 0 && (
        <div className="card">
          <div className="card-title">Looks like an EMI</div>
          <div className="rows">
            {candidates.map((c) => (
              <div className="row" key={c.merchant}>
                <div className="main">
                  <div className="title">
                    {c.merchant} <span className={`pill ${c.confidence === "likely" ? "info" : "warn"}`}>{c.confidence}</span>
                  </div>
                  <div className="sub" style={{ whiteSpace: "normal" }}>
                    {inr(c.amount)} a month, seen {c.occurrences} times. {c.reason}
                  </div>
                </div>
                <button className="btn" onClick={() => track(c)}>Track as loan</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {active.length === 0 && closed.length === 0 && (
        <div className="card empty">
          <h3>No loans yet</h3>
          <p style={{ maxWidth: 440, margin: "0 auto 16px" }}>
            Add a loan to see how much is left, what it costs in interest, and how much you would save by paying a bit more each month.
          </p>
          <button className="btn btn-primary" onClick={() => setForm({})}>Add your first loan</button>
        </div>
      )}

      {active.length > 0 && <div className="loan-list">{active.map(card)}</div>}

      {closed.length > 0 && (
        <>
          <h2 className="small muted" style={{ textTransform: "uppercase", letterSpacing: 0.5 }}>Paid off</h2>
          <div className="loan-list">{closed.map(card)}</div>
        </>
      )}

      {form && <LoanForm initial={form} onClose={() => setForm(null)} onSaved={done} onDeleted={done} />}
    </div>
  );
}

function Loans() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "cards" ? "cards" : "loans";
  const pick = (t) => setParams(t === "loans" ? {} : { tab: t }, { replace: true });
  const tabs = (
    <div className="seg" style={{ alignSelf: "flex-start" }}>
      <button className={tab === "loans" ? "on" : ""} onClick={() => pick("loans")}>Loans</button>
      <button className={tab === "cards" ? "on" : ""} onClick={() => pick("cards")}>Credit cards</button>
    </div>
  );
  if (tab === "cards") {
    return (
      <div className="stack">
        <div className="page-head">
          <h1>Loans</h1>
        </div>
        {tabs}
        <Cards />
      </div>
    );
  }
  return <LoanList tabs={tabs} />;
}

export default Loans;
