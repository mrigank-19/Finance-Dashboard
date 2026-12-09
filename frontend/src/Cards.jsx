import { useState, useEffect, useRef } from "react";
import { API_BASE, inr, monthYear, monthsLabel, fullDate } from "./api";
import CardForm from "./CardForm";
import PayoffChart from "./PayoffChart";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
// "in n months" as a month label, counted from this month
function endLabel(months) {
  const d = new Date();
  const index = d.getFullYear() * 12 + d.getMonth() + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return monthYear(`${y}-${String(m).padStart(2, "0")}-01`);
}

function Method({ title, tag, plan, best }) {
  return (
    <div className={`card method-card ${best ? "best" : ""}`}>
      <div className="card-title">
        <span>{title}</span>
        {best && <span className="pill good">Cheaper</span>}
      </div>
      <p className="small muted" style={{ marginBottom: 12 }}>{tag}</p>
      {plan.never ? (
        <p className="neg" style={{ fontWeight: 650 }}>This budget never clears the cards. Raise it above the interest being added each month.</p>
      ) : (
        <>
          <div className="big num"><CountUp value={plan.total_interest} /></div>
          <p className="small muted" style={{ marginBottom: 12 }}>interest paid in total</p>
          <div className="method-row"><span>Debt-free</span><b>{endLabel(plan.months)} <span className="muted small">({monthsLabel(plan.months)})</span></b></div>
          <div className="method-order small">
            {plan.order.map((o, i) => (
              <span key={o.name}>{i + 1}. {o.name} <span className="muted">month {o.month}</span></span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Optimizer({ reloadKey }) {
  const [extra, setExtra] = useState(null);
  const [res, setRes] = useState(null);
  const [failed, setFailed] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    let cancelled = false;
    const wait = first.current ? 0 : 160;
    const timer = setTimeout(() => {
      const q = extra === null ? "" : `?extra=${extra}`;
      fetch(`${API_BASE}/cards/payoff${q}`)
        .then((r) => {
          if (!r.ok) throw new Error("bad response");
          return r.json();
        })
        .then((json) => {
          if (cancelled) return;
          first.current = false;
          setRes(json);
          setFailed(false);
          if (extra === null && json.owing) setExtra(json.extra);
        })
        .catch(() => !cancelled && setFailed(true));
    }, wait);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [extra, reloadKey]);

  if (failed) return <div className="card empty"><h3>Couldn&apos;t run the numbers</h3><p>Check that the backend is running.</p></div>;
  if (!res) return <Loading label="Totting up your cards" />;
  if (!res.owing) return null;

  const { avalanche: av, snowball: sb, verdict, minimum_only: base, spare } = res;
  const shown = extra ?? res.extra;
  const maxExtra = Math.min(200000, Math.max(10000, Math.ceil(res.total_balance / 2 / 5000) * 5000));
  const both = !av.never && !sb.never;

  return (
    <div className="stack">
      <div className="card">
        <div className="card-title">Pay it off faster</div>
        <p className="small muted" style={{ marginBottom: 14 }}>
          Minimums on all your cards come to <b className="num">{inr(res.min_total)}</b> a month. Everything you add on top goes to one card at a
          time, and when a card is cleared its payment rolls onto the next.
          {spare && spare.surplus !== null && (
            <> You have about <b className="num">{inr(Math.max(0, spare.surplus))}</b> spare each month
              {spare.suggested_extra > 0 && <>; half of it is <b className="num">{inr(spare.suggested_extra)}</b>{" "}
                {shown !== spare.suggested_extra && <button className="link-btn" onClick={() => setExtra(spare.suggested_extra)}>Use this</button>}</>}.
            </>
          )}
        </p>
        <div className="slider-block">
          <div className="slider-head">
            <span>Extra every month</span>
            <b className="num">+{inr(shown)}</b>
          </div>
          <input className="slider" type="range" min="0" max={maxExtra} step="500" value={Math.min(shown, maxExtra)}
                 onChange={(e) => setExtra(Number(e.target.value))} aria-label="Extra amount each month" />
          <div className="slider-scale small muted"><span>₹0</span><span>Monthly budget {inr(res.budget)}</span><span>{inr(maxExtra)}</span></div>
        </div>
      </div>

      {verdict && (
        <div className={`notice ${verdict.winner === "same" ? "" : "good"}`}>
          {verdict.winner === "same"
            ? verdict.same_order
              ? "Both methods pay the cards in the same order here, so they cost the same."
              : "Both methods cost about the same here."
            : <>Avalanche saves <b className="num">{inr(verdict.interest_saved)}</b> in interest
              {verdict.months_diff > 0 && <> and finishes <b>{monthsLabel(verdict.months_diff)}</b> sooner</>} compared with snowball.
              {" "}Snowball clears the smallest card first, which feels faster, but it costs you that much.</>}
        </div>
      )}

      <div className="grid-2">
        <Method title="Avalanche" tag="Highest interest rate first. Cheapest overall." plan={av} best={verdict?.winner === "avalanche"} />
        <Method title="Snowball" tag="Smallest balance first. Quicker first win." plan={sb} best={false} />
      </div>

      {both && (
        <div className="card">
          <div className="card-title">What you still owe</div>
          <PayoffChart avalanche={av.timeline} snowball={sb.timeline} />
          <div className="legend small muted" style={{ marginTop: 8 }}>
            <span><i className="dot" style={{ background: "var(--accent)" }} />Avalanche</span>
            <span><i className="dot" style={{ background: "var(--c4)" }} />Snowball</span>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title">If you only paid the minimums</div>
        {base.never ? (
          <p>
            <b className="neg">{base.stuck.join(", ")}</b> would never clear: the minimum doesn&apos;t even cover the monthly interest, so the
            balance keeps growing.
          </p>
        ) : (
          <p>
            It would take <b>{monthsLabel(base.months)}</b> and cost <b className="num">{inr(base.total_interest)}</b> in interest
            {!av.never && <>, which is <b className="num neg">{inr(base.total_interest - av.total_interest)}</b> more than the avalanche plan above</>}.
          </p>
        )}
        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table className="txns compact">
            <thead>
              <tr><th>Extra a month</th><th className="r">Debt-free in</th><th className="r">Interest</th></tr>
            </thead>
            <tbody>
              {res.sensitivity.map((s) => (
                <tr key={s.extra}>
                  <td>+{inr(s.extra)}</td>
                  <td className="r num">{s.never ? "never" : monthsLabel(s.months)}</td>
                  <td className="r num">{s.never ? "-" : inr(s.total_interest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>Table uses the avalanche method.</p>
      </div>

      <div className="card about-card">
        <div className="card-title">How this works</div>
        <p className="small muted">
          Each month interest (rate ÷ 12) is added to every card, minimums are paid, and the rest of your budget goes to one card at a time.
          Real cards charge interest daily and not at all on bills paid in full, and this assumes you stop spending on them, so treat the
          result as a close estimate. Paying a card off completely each month means none of this applies to you.
        </p>
      </div>
    </div>
  );
}

function Cards() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [form, setForm] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    fetch(`${API_BASE}/cards`)
      .then((r) => {
        if (!r.ok) throw new Error("bad response");
        return r.json();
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
  if (!data) return <Loading label="Totting up your cards" />;
  if (!data.ready) {
    return (
      <div className="card empty">
        <h3>One setup step left</h3>
        <p>Run <b>backend/db/migration_stage8.sql</b> in MySQL Workbench, then refresh this page.</p>
      </div>
    );
  }

  const { cards, totals } = data;
  const reload = () => setReloadKey((k) => k + 1);
  const done = () => {
    setForm(null);
    reload();
  };
  const owing = cards.filter((c) => c.balance > 0);
  const highest = owing.length ? Math.max(...owing.map((c) => c.apr)) : null;

  return (
    <div className="stack">
      <div className="page-actions">
        <button className="btn btn-primary" onClick={() => setForm({})}>+ Add card</button>
      </div>

      {cards.length === 0 ? (
        <div className="card empty">
          <h3>No credit cards yet</h3>
          <p style={{ maxWidth: 460, margin: "0 auto 16px" }}>
            Add the cards where you carry a balance. You will see which one to pay first and what it saves you.
          </p>
          <button className="btn btn-primary" onClick={() => setForm({})}>Add your first card</button>
        </div>
      ) : (
        <>
          <div className="grid-4 loan-stats">
            <div className="card">
              <div className="card-title">You owe</div>
              <div className="big num"><CountUp value={totals.balance} /></div>
            </div>
            <div className="card">
              <div className="card-title">Minimums due</div>
              <div className="big num"><CountUp value={totals.min_total} /></div>
            </div>
            <div className="card">
              <div className="card-title">Interest this month</div>
              <div className="big num neg"><CountUp value={totals.monthly_interest} /></div>
            </div>
            <div className="card">
              <div className="card-title">Highest rate</div>
              <div className="big">{highest === null ? "-" : `${highest}%`}</div>
            </div>
          </div>

          <div className="card">
            <div className="card-title"><span>Your cards</span><span className="muted">{cards.length}</span></div>
            <div className="rows">
              {cards.map((c) => (
                <button className="row row-btn" key={c.card_id} onClick={() => setForm(c)}>
                  <div className="main">
                    <div className="title">{c.name}</div>
                    <div className="sub">
                      {c.apr}% a year · minimum {inr(c.min_payment)}
                      {c.updated ? ` · balance as of ${fullDate(c.updated)}` : ""}
                    </div>
                  </div>
                  <div className="amt num">
                    {c.balance > 0 ? inr(c.balance) : <span className="pill good">Clear</span>}
                    {c.balance > 0 && <div className="sub neg">{inr(c.monthly_interest)} interest a month</div>}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <Optimizer reloadKey={reloadKey} />
        </>
      )}

      {form && <CardForm initial={form} onClose={() => setForm(null)} onSaved={done} onDeleted={done} />}
    </div>
  );
}

export default Cards;
