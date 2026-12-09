import { useState, useEffect } from "react";
import { API_BASE, inr, fullDate, shortDate } from "./api";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
const STATUS = {
  active: { label: "Active", cls: "good" },
  overdue: { label: "Overdue", cls: "warn" },
  dormant: { label: "Dormant", cls: "bad" },
};

function Subscriptions() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [message, setMessage] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    fetch(`${API_BASE}/subscriptions`)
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

  const hide = (merchant) =>
    fetch(`${API_BASE}/subscriptions/hide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ merchant }),
    })
      .then((res) => res.json())
      .then((json) => {
        setMessage(json.status === "success" ? `${merchant} is no longer counted as a subscription.` : json.message);
        if (json.status === "success") setReloadKey((k) => k + 1);
      })
      .catch(() => setMessage("Could not reach the backend."));

  const unhide = (merchant) =>
    fetch(`${API_BASE}/subscriptions/hide?merchant=${encodeURIComponent(merchant)}`, { method: "DELETE" })
      .then((res) => res.json())
      .then((json) => {
        setMessage(json.status === "success" ? `${merchant} is back in the list.` : json.message);
        if (json.status === "success") setReloadKey((k) => k + 1);
      })
      .catch(() => setMessage("Could not reach the backend."));

  if (error) {
    return <div className="card empty"><h3>Can&apos;t reach the backend</h3><p>Make sure the FastAPI server is running on port 8000, then refresh.</p></div>;
  }
  if (!data) return <Loading label="Spotting subscriptions" />;

  const { summary, subscriptions, hidden, insights } = data;

  if (subscriptions.length === 0 && hidden.length === 0) {
    return (
      <div className="card empty">
        <h3>No subscriptions found yet</h3>
        <p style={{ maxWidth: 460, margin: "0 auto" }}>
          A subscription shows up once the same amount has been charged at least 3 times at a regular interval, and the payee has a name
          (tag it in Transactions). Import a few months of statements to get started.
        </p>
      </div>
    );
  }

  return (
    <div className="stack">
      {message && <div className="notice">{message}</div>}

      <div className="card">
        <div className="card-title">What they cost</div>
        <div className="big num"><CountUp value={summary.annual} /> <span className="muted small" style={{ fontWeight: 500, letterSpacing: 0 }}>a year</span></div>
        <p className="small muted" style={{ marginTop: 6 }}>
          {summary.count} subscription{summary.count === 1 ? "" : "s"} · {inr(summary.monthly)} a month
          {summary.overdue_count > 0 && ` · ${summary.overdue_count} late`}
          {summary.dormant_count > 0 && ` · ${summary.dormant_count} dormant (not counted)`}
        </p>
      </div>

      {insights.length > 0 && (
        <div className="insights">
          {insights.map((i) => (
            <div className="insight" key={i.text}><i className={`dot ${i.tone}`} /><span>{i.text}</span></div>
          ))}
        </div>
      )}

      <div className="card">
        <div className="card-title"><span>Subscriptions</span><span className="muted">{subscriptions.length}</span></div>
        <p className="small muted" style={{ marginBottom: 12 }}>
          Fixed amounts charged on a schedule, biggest yearly cost first. The app sees payments, not usage, so check the ones you don&apos;t remember using.
          Rent and EMIs can look like subscriptions; use &quot;Not a subscription&quot; to hide them.
        </p>
        <div className="rows">
          {subscriptions.map((s) => {
            const st = STATUS[s.status];
            return (
              <div className={`row sub-row ${s.status}`} key={`${s.merchant}-${s.frequency}`}>
                <div className="main">
                  <div className="title">
                    {s.merchant} <span className="chip">{s.frequency}</span> <span className={`pill ${st.cls}`}>{st.label}</span>
                    {s.price_change && (
                      <span className={`pill ${s.price_change.pct > 0 ? "bad" : "good"}`} title={`was ${inr(s.price_change.from)}`}>
                        {s.price_change.pct > 0 ? "▲" : "▼"} {Math.abs(s.price_change.pct)}%
                      </span>
                    )}
                  </div>
                  <div className="sub" style={{ whiteSpace: "normal" }}>
                    {s.status === "dormant"
                      ? `Last charged ${fullDate(s.last_date)} (${s.days_since_last} days ago). Looks cancelled.`
                      : s.status === "overdue"
                        ? `Was due ${shortDate(s.next_expected)}, nothing charged since ${shortDate(s.last_date)}.`
                        : `Next about ${shortDate(s.next_expected)} · charged ${s.occurrences} times since ${shortDate(s.first_date)}`}
                    {s.price_change && s.status !== "dormant" && ` · was ${inr(s.price_change.from)}, now ${inr(s.price_change.to)}`}
                  </div>
                  <button className="link-btn small" onClick={() => hide(s.merchant)}>Not a subscription</button>
                </div>
                <div className="amt num">
                  {inr(s.annual_cost)}<span className="muted small"> /yr</span>
                  <div className="sub">{inr(s.amount)} per charge</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {hidden.length > 0 && (
        <div className="card">
          <div className="card-title">Hidden</div>
          <div className="rows">
            {hidden.map((m) => (
              <div className="row" key={m}>
                <div className="main"><div className="title">{m}</div></div>
                <button className="link-btn" onClick={() => unhide(m)}>Show again</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default Subscriptions;
