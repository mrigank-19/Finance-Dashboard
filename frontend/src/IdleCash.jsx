import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { API_BASE, inr, shortDate } from "./api";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
const DAY_CHOICES = [14, 30, 60, 90];
const MIN_CHOICES = [10000, 25000, 50000, 100000];

function IdleCash() {
  const [days, setDays] = useState(30);
  const [minIdle, setMinIdle] = useState(25000);
  const [buffer, setBuffer] = useState(1);
  const [res, setRes] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`${API_BASE}/idle?days=${days}&min_idle=${minIdle}&buffer_months=${buffer}`)
        .then((r) => {
          if (!r.ok) throw new Error("bad response");
          return r.json();
        })
        .then((json) => {
          if (!cancelled) {
            setRes(json);
            setFailed(false);
          }
        })
        .catch(() => !cancelled && setFailed(true));
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [days, minIdle, buffer]);

  if (failed) return <div className="card empty"><h3>Couldn&apos;t check your accounts</h3><p>Make sure the backend is running, then refresh.</p></div>;
  if (!res) return <Loading label="Looking for idle cash" />;

  const flagged = res.accounts.filter((a) => a.flagged);
  const rest = res.accounts.filter((a) => !a.flagged);

  return (
    <div className="stack">
      {res.accounts.length === 0 ? (
        <div className="card empty">
          <h3>No bank accounts yet</h3>
          <p><Link to="/import" style={{ color: "var(--accent)", fontWeight: 600 }}>Import a bank statement</Link> and this page will look for money that is just sitting there.</p>
        </div>
      ) : (
        <>
          {flagged.length > 0 ? (
            <div className="card idle-hero">
              <div className="card-title">Money sitting idle</div>
              <div className="big num"><CountUp value={res.idle_total} /></div>
              <p style={{ marginTop: 8 }}>
                has not been touched for {res.params.days}+ days. In a liquid fund (about {res.rates.liquid}% a year) instead of a savings account
                ({res.rates.savings}%), it could earn about <b className="num pos">{inr(res.yearly_gain)}</b> more over a year.
              </p>
            </div>
          ) : (
            <div className="card idle-hero calm">
              <div className="card-title">Nothing idle</div>
              <div className="medium">No account has {inr(res.params.min_idle)} or more sitting still for {res.params.days} days.</div>
              <p className="small muted" style={{ marginTop: 6 }}>Your money is moving. Lower the amount below to look for smaller pots.</p>
            </div>
          )}

          {res.better_use && flagged.length > 0 && (
            <div className="notice warn">
              Before moving money to a fund: <b>{res.better_use.name}</b> costs you {res.better_use.rate}% a year, more than a liquid fund
              earns. Paying it down is a better use of idle cash.{" "}
              <Link to={res.better_use.kind === "card" ? "/loans?tab=cards" : "/loans"} style={{ color: "inherit", fontWeight: 700 }}>See {res.better_use.kind === "card" ? "cards" : "loans"}</Link>
            </div>
          )}

          <div className="card">
            <div className="card-title">What counts as idle</div>
            <div className="idle-controls">
              <div>
                <div className="small muted" style={{ marginBottom: 6 }}>Untouched for at least</div>
                <div className="seg">
                  {DAY_CHOICES.map((d) => (
                    <button key={d} className={days === d ? "on" : ""} onClick={() => setDays(d)}>{d} days</button>
                  ))}
                </div>
              </div>
              <div>
                <div className="small muted" style={{ marginBottom: 6 }}>Flag when at least</div>
                <div className="seg">
                  {MIN_CHOICES.map((m) => (
                    <button key={m} className={minIdle === m ? "on" : ""} onClick={() => setMinIdle(m)}>{inr(m)}</button>
                  ))}
                </div>
              </div>
            </div>
            <div className="slider-block">
              <div className="slider-head">
                <span>Keep for everyday spending</span>
                <b className="num">{buffer === 0 ? "nothing" : `${buffer} month${buffer === 1 ? "" : "s"}`}</b>
              </div>
              <input className="slider" type="range" min="0" max="6" step="0.5" value={buffer}
                     onChange={(e) => setBuffer(Number(e.target.value))} aria-label="Months of spending to keep" />
              <div className="slider-scale small muted">
                <span>0</span>
                <span>{res.avg_spend === null ? "no spending data yet" : `${inr(res.buffer)} kept (you spend about ${inr(res.avg_spend)} a month)`}</span>
                <span>6 months</span>
              </div>
            </div>
          </div>

          {flagged.map((a) => (
            <div className="card idle-card" key={a.account_id}>
              <div className="idle-top">
                <div className="main">
                  <div className="title">{a.account_name}</div>
                  <div className="sub">Balance {inr(a.balance)} · lowest in the last {res.params.days} days {inr(a.lowest_balance)}</div>
                </div>
                <div className="amt num">{inr(a.idle)}<small className="muted">idle</small></div>
              </div>
              <p className="idle-suggest">
                You have <b className="num">{inr(a.idle)}</b> idle in <b>{a.account_name}</b>. Moving it to a liquid fund could earn about{" "}
                <b className="num pos">{inr(a.yearly_gain)}</b> more this year ({a.rate}% → about {res.rates.liquid}%).
              </p>
              {a.kept > 0 && <p className="small muted">{inr(a.kept)} stays behind for everyday spending.</p>}
              {a.stale && (
                <p className="small muted">
                  Latest transaction here is from {shortDate(a.last_txn)}. Import a fresh statement so this reflects today.
                </p>
              )}
            </div>
          ))}

          {rest.length > 0 && (
            <div className="card">
              <div className="card-title">Other accounts</div>
              <div className="rows">
                {rest.map((a) => (
                  <div className="row" key={a.account_id}>
                    <div className="main">
                      <div className="title">{a.account_name}</div>
                      <div className="sub">Lowest balance in {res.params.days} days: {inr(a.lowest_balance)}</div>
                    </div>
                    <div className="amt num">
                      {inr(a.balance)}
                      <div className="sub">{a.idle > 0 ? `${inr(a.idle)} idle, under your limit` : "in use"}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card about-card">
            <div className="card-title">How this works</div>
            <p className="small muted">
              For each bank account the app rebuilds the balance for every day of the window and takes the lowest one: that money never moved.
              It keeps the cushion you set for everyday spending and rounds the rest down to the nearest ₹1,000. The two rates are rough
              assumptions ({res.rates.savings}% for a savings account unless you set one, about {res.rates.liquid}% for a liquid fund), not live quotes.
              Liquid funds are market-linked, so returns aren&apos;t guaranteed. This is information, not investment advice.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

export default IdleCash;
