import { useState, useEffect } from "react";
import { API_BASE, inr, shortDate, daysLabel } from "./api";
import StaleNotice from "./StaleNotice";
import Subscriptions from "./Subscriptions";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
function SeriesRow({ s, stale }) {
  const due = s.status === "active" && s.days_until < 0;
  return (
    <div className="row">
      <div className="main">
        <div className="title">
          {s.merchant} <span className="chip">{s.frequency}</span>
        </div>
        <div className="sub">
          {s.status === "active"
            ? `${due ? "Due " : "Next "}${stale ? shortDate(s.next_expected) : `${daysLabel(s.days_until)} (${shortDate(s.next_expected)})`}`
            : `Last paid ${shortDate(s.last_date)}`}
          {s.account_name ? ` · ${s.account_name}` : ""} · {s.occurrences} payments
        </div>
      </div>
      <div className="amt num">
        {s.fixed_amount ? "" : "~"}{inr(s.amount)}
        <div className="sub">{inr(s.monthly_cost * 12)} / year</div>
      </div>
    </div>
  );
}

function Section({ title, hint, items, stale }) {
  if (items.length === 0) return null;
  return (
    <div className="card">
      <div className="card-title"><span>{title}</span><span className="muted">{items.length}</span></div>
      {hint && <p className="small muted" style={{ marginBottom: 12 }}>{hint}</p>}
      <div className="rows">
        {items.map((s) => <SeriesRow key={`${s.merchant}-${s.account_id}-${s.txn_type}`} s={s} stale={stale} />)}
      </div>
    </div>
  );
}

function Recurring() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState("all");

  const load = () => {
    fetch(`${API_BASE}/recurring`)
      .then((res) => res.json())
      .then((json) => {
        setData(json);
        setError(false);
      })
      .catch(() => setError(true));
  };

  useEffect(() => {
    load();
  }, []);

  const handleFlag = () => {
    fetch(`${API_BASE}/recurring/detect`, { method: "POST" })
      .then((res) => res.json())
      .then((json) => setMessage(`Marked ${json.flagged} transactions across ${json.series} recurring payments in your ledger.`))
      .catch(() => setMessage("Something went wrong. Is the backend running?"));
  };

  if (error) {
    return (
      <div className="card empty">
        <h3>Can&apos;t reach the backend</h3>
        <p>Make sure the FastAPI server is running on port 8000, then refresh.</p>
      </div>
    );
  }
  if (!data) return <Loading label="Finding repeating payments" />;

  const stale = data.stale_days > 7;
  const active = data.series.filter((s) => s.status === "active");
  const bills = active.filter((s) => s.txn_type === "debit");
  const income = active.filter((s) => s.txn_type === "credit");
  const lapsed = data.series.filter((s) => s.status === "lapsed");

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Recurring</h1>
        <button className="btn" onClick={handleFlag}>Mark in ledger</button>
      </div>

      <div className="seg" style={{ alignSelf: "flex-start" }}>
        <button className={tab === "all" ? "on" : ""} onClick={() => setTab("all")}>All recurring</button>
        <button className={tab === "subs" ? "on" : ""} onClick={() => setTab("subs")}>Subscription audit</button>
      </div>

      <StaleNotice dataThrough={data.data_through} staleDays={data.stale_days} />
      {message && tab === "all" && <div className="notice">{message}</div>}

      {tab === "subs" ? (
        <Subscriptions />
      ) : data.series.length === 0 ? (
        <div className="card empty">
          <h3>No recurring payments found yet</h3>
          <p>A payment shows up here once it has repeated at least 3 times at a regular interval. Import a few months of statements to get started.</p>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="card-title">Fixed commitments</div>
            <div className="big num"><CountUp value={data.monthly_commitments} /> <span className="muted small" style={{ fontWeight: 500, letterSpacing: 0 }}>/ month</span></div>
            <p className="small muted" style={{ marginTop: 6 }}>
              {bills.length} active bills and subscriptions · {inr(data.monthly_commitments * 12)} a year
            </p>
          </div>

          <Section title="Bills & subscriptions" items={bills} stale={stale} />
          <Section title="Regular income" items={income} stale={stale} />
          <Section
            title="Possibly cancelled"
            hint="These stopped repeating. If you cancelled them, nothing to do."
            items={lapsed}
            stale={stale}
          />
        </>
      )}
    </div>
  );
}

export default Recurring;
