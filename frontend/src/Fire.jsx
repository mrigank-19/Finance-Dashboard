import { useState, useEffect } from "react";
import { API_BASE, inr, monthsLabel, monthYear } from "./api";
import ProgressBar from "./ProgressBar";
import FireChart from "./FireChart.jsx";
import Disclosure from "./Disclosure.jsx";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
const FIELDS = [
  { key: "monthly_expense", label: "Monthly expenses (₹)", step: 1000, hint: "your last 3 full months" },
  { key: "corpus", label: "Saved so far (₹)", step: 10000, hint: "your net worth today" },
  { key: "monthly_saving", label: "Saving each month (₹)", step: 1000, hint: "what was left after spending" },
  { key: "return_pct", label: "Expected return (% a year)", step: 0.5 },
  { key: "inflation_pct", label: "Inflation (% a year)", step: 0.5 },
  { key: "swr_pct", label: "Withdrawal rate (%)", step: 0.1 },
  { key: "age", label: "Your age (optional)", step: 1 },
];
const CUT_CATEGORIES = 6;

function buildQuery(over, cuts, extra) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(over)) {
    if (value !== "" && Number.isFinite(Number(value))) q.set(key, value);
  }
  const cutText = Object.entries(cuts).filter(([, pct]) => pct > 0).map(([name, pct]) => `${name}:${pct}`).join(",");
  if (cutText) q.set("cuts", cutText);
  if (Number(extra) > 0) q.set("extra_income", extra);
  return q.toString();
}

const when = (months) => (months === null || months === undefined ? "Not within 100 years" : months === 0 ? "Already there" : monthsLabel(months));

function Hero({ plan, inputs }) {
  if (plan.status === "reached") {
    return (
      <div className="card fire-hero">
        <div className="card-title">Your FIRE number</div>
        <div className="big num"><CountUp value={plan.fire_number} /></div>
        <p style={{ marginTop: 8 }}>
          You have already reached it. Your {inr(inputs.corpus)} could pay about <b className="num pos">{inr(plan.passive_income_now)}</b> a month at a {inputs.swr_pct}% withdrawal rate.
        </p>
      </div>
    );
  }
  return (
    <div className="card fire-hero">
      <div className="card-title">Financially independent in</div>
      {plan.status === "never" ? (
        <>
          <div className="big num">Not within 100 years</div>
          <p style={{ marginTop: 8 }}>At these numbers the pot never reaches {inr(plan.fire_number)}. Try saving more, spending less or a lean plan below.</p>
        </>
      ) : (
        <>
          <div className="big num">{monthsLabel(plan.months)}</div>
          <p style={{ marginTop: 8 }}>
            around <b>{monthYear(plan.date)}</b>
            {plan.age_at_fire !== null && <>, at about age <b>{Math.round(plan.age_at_fire)}</b></>}.
          </p>
        </>
      )}
      <div className="fire-progress">
        <div className="small muted" style={{ display: "flex", justifyContent: "space-between" }}>
          <span>{inr(Math.max(0, inputs.corpus))} saved</span>
          <span>FIRE number {inr(plan.fire_number)}</span>
        </div>
        <ProgressBar pct={plan.progress_pct} status="ok" />
        <p className="small muted">
          {plan.progress_pct}% of the way. Today your savings could pay about {inr(plan.passive_income_now)} a month.
          {plan.future_fire_number !== null && <> In the money of that day the target is about {inr(plan.future_fire_number)}.</>}
        </p>
      </div>
    </div>
  );
}

function Compare({ res }) {
  const sc = res.scenario;
  const base = { saving: res.inputs.monthly_saving, expense: res.inputs.monthly_expense, number: res.plan.fire_number, months: res.plan.months, date: res.plan.date };
  let headline;
  if (sc.reaches_when_never) headline = { cls: "good", text: `From never to ${monthsLabel(sc.months)}` };
  else if (sc.months === null) headline = { cls: "warn", text: "Still not within 100 years" };
  else if (sc.months_earlier > 0) headline = { cls: "good", text: `${monthsLabel(sc.months_earlier)} sooner` };
  else if (sc.months_earlier < 0) headline = { cls: "bad", text: `${monthsLabel(-sc.months_earlier)} later` };
  else headline = { cls: "info", text: "No change" };
  return (
    <div className="compare">
      <div className="compare-head">
        <span className="small muted">What it does to your plan</span>
        <span className={`pill ${headline.cls}`}>{headline.text}</span>
      </div>
      <table className="txns compact">
        <thead><tr><th></th><th className="r">Now</th><th className="r">What if</th></tr></thead>
        <tbody>
          <tr><td>Saving each month</td><td className="r num">{inr(base.saving)}</td><td className="r num pos">{inr(sc.monthly_saving)}</td></tr>
          <tr><td>Expenses each month</td><td className="r num">{inr(base.expense)}</td><td className="r num">{inr(sc.monthly_expense)}</td></tr>
          <tr><td>FIRE number</td><td className="r num">{inr(base.number)}</td><td className="r num">{inr(sc.fire_number)}</td></tr>
          <tr><td>Time to FIRE</td><td className="r num">{when(base.months)}</td><td className="r num">{when(sc.months)}</td></tr>
          <tr><td>Around</td><td className="r num">{base.date ? monthYear(base.date) : "-"}</td><td className="r num">{sc.date ? monthYear(sc.date) : "-"}</td></tr>
          <tr><td>Savings in 10 years</td><td className="r num">{inr(res.plan.corpus_10y)}</td><td className="r num">{inr(sc.corpus_10y)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function Fire() {
  const [over, setOver] = useState({});
  const [cuts, setCuts] = useState({});
  const [extra, setExtra] = useState("");
  const [res, setRes] = useState(null);
  const [problem, setProblem] = useState("");
  const [failed, setFailed] = useState(false);

  const query = buildQuery(over, cuts, extra);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`${API_BASE}/fire${query ? `?${query}` : ""}`)
        .then((r) =>
          r.json().then((json) => {
            if (cancelled) return;
            setFailed(false);
            if (r.ok) {
              setRes(json);
              setProblem("");
            } else {
              setProblem(typeof json.detail === "string" ? json.detail : "Those numbers don't work. Check the fields above.");
            }
          })
        )
        .catch(() => !cancelled && setFailed(true));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  if (failed) return <div className="card empty"><h3>Can&apos;t reach the backend</h3><p>Make sure the FastAPI server is running on port 8000, then refresh.</p></div>;
  if (!res) return <Loading label="Running the numbers" />;

  const typed = Object.keys(over).length > 0;
  const hasWhatIf = Object.values(cuts).some((p) => p > 0) || Number(extra) > 0;
  const cutRows = (res.categories || []).filter((c) => !c.name.includes(",")).slice(0, CUT_CATEGORIES);
  const disclaimer = (res.notes || []).filter((n) => n.includes("not advice"));
  const warnings = (res.notes || []).filter((n) => !n.includes("not advice"));

  const assumptions = `${inr(res.inputs?.monthly_expense || 0)} a month · ${res.inputs?.return_pct ?? ""}% return · ${res.inputs?.inflation_pct ?? ""}% inflation`;

  return (
    <div className="stack">
      {problem && <div className="notice warn" role="alert">{problem}</div>}

      {!res.ready ? (
        <div className="card empty"><h3>Not enough to go on yet</h3><p>{res.message}</p></div>
      ) : (
        <>
          {warnings.map((n) => <div className="notice warn" key={n}>{n}</div>)}
          <Hero plan={res.plan} inputs={res.inputs} />

          <div className="grid-4 fire-tiers">
            {res.tiers.map((t) => (
              <div className={`card ${t.key === "regular" ? "tier-main" : ""}`} key={t.key}>
                <div className="card-title"><span>{t.label} FIRE</span></div>
                <div className="big num" style={{ fontSize: 26 }}><CountUp value={t.fire_number} /></div>
                <p className="small muted" style={{ marginTop: 4 }}>living on {inr(t.monthly_expense)} a month</p>
                <p style={{ marginTop: 8, fontWeight: 650 }}>{when(t.months)}{t.age_at_fire !== null && t.months ? ` · age ${Math.round(t.age_at_fire)}` : ""}</p>
              </div>
            ))}
          </div>

          <div className="card">
            <div className="card-title"><span>Your savings over time</span><span className="muted" style={{ textTransform: "none", letterSpacing: 0 }}>in today&apos;s rupees</span></div>
            <FireChart points={res.chart.points} target={res.chart.target} scenarioTarget={res.chart.scenario_target}
              months={res.plan.months} scenarioMonths={res.scenario ? res.scenario.months : null} />
            <div className="legend small" style={{ marginTop: 8 }}>
              <span><i className="dot" style={{ background: "var(--c1)" }} />Now</span>
              {res.scenario && <span><i className="dot" style={{ background: "var(--c3)" }} />What if</span>}
              <span className="muted">Dashed line: FIRE number. Real return after inflation: {res.real_return_pct}%</span>
            </div>
          </div>

        </>
      )}

      <Disclosure key={res.ready ? "ready" : "empty"} className="card" defaultOpen={!res.ready} title="Your assumptions" summary={assumptions}>
        <div className="disc-tools">
          {typed && <button className="link-btn" onClick={() => setOver({})}>Use my own data</button>}
        </div>
        <div className="field-row fire-inputs">
          {FIELDS.map((f) => {
            const fromData = f.hint && over[f.key] === undefined;
            return (
              <label className="field" key={f.key}>
                <span>{f.label}</span>
                <input
                  className="input" type="number" step={f.step} inputMode="decimal"
                  value={over[f.key] ?? res.inputs?.[f.key] ?? ""}
                  placeholder={res.defaults?.[f.key] !== null && res.defaults?.[f.key] !== undefined ? String(res.defaults[f.key]) : ""}
                  onChange={(e) => setOver({ ...over, [f.key]: e.target.value })}
                />
                {fromData && <small className="muted">from {f.hint}</small>}
              </label>
            );
          })}
        </div>
      </Disclosure>

      {res.ready && (
        <>
          <Disclosure className="card" title="Try cutting spending" summary={res.scenario ? `${when(res.scenario.months)} instead of ${when(res.plan.months)}` : "Slide a category down to see the difference"}>
            <p className="small muted" style={{ marginBottom: 6 }}>Cutting spending helps twice: you save more and you need a smaller pot.</p>
            {cutRows.length === 0 ? <p className="small muted">No spending categories to cut yet.</p> : (
              <div className="whatif-list">
                {cutRows.map((c) => {
                  const pct = cuts[c.name] || 0;
                  return (
                    <div className="whatif-row" key={c.name}>
                      <div className="slider-head">
                        <span>{c.name} <span className="small muted">({inr(c.avg)} a month)</span></span>
                        <b>{pct > 0 ? `−${pct}% · saves ${inr(c.avg * pct / 100)}` : "no change"}</b>
                      </div>
                      <input className="slider" type="range" min="0" max="100" step="5" value={pct} aria-label={`Cut ${c.name}`}
                        onChange={(e) => setCuts({ ...cuts, [c.name]: Number(e.target.value) })} />
                    </div>
                  );
                })}
              </div>
            )}
            <label className="field" style={{ maxWidth: 260, marginTop: 14 }}>
              <span>Extra income each month (₹)</span>
              <input className="input" type="number" min="0" step="1000" value={extra} placeholder="0" onChange={(e) => setExtra(e.target.value)} />
            </label>
            {hasWhatIf && <button className="link-btn" style={{ marginTop: 10 }} onClick={() => { setCuts({}); setExtra(""); }}>Reset</button>}
            {res.scenario && <Compare res={res} />}
          </Disclosure>

          <Disclosure className="card" title="More scenarios" summary="Saving more, or different returns">
            <div className="grid-2">
            <div>
              <h3 className="sub-h">If you save more</h3>
              <table className="txns compact">
                <thead><tr><th>Saving each month</th><th className="r">Time to FIRE</th></tr></thead>
                <tbody>
                  {res.sensitivity.savings.map((s) => (
                    <tr key={s.extra}><td>{inr(s.monthly_saving)}{s.extra > 0 && <span className="muted small"> (+{inr(s.extra)})</span>}</td><td className="r num">{when(s.months)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h3 className="sub-h">If returns differ</h3>
              <table className="txns compact">
                <thead><tr><th>Return a year</th><th className="r">Time to FIRE</th></tr></thead>
                <tbody>
                  {res.sensitivity.returns.map((s) => (
                    <tr key={s.return_pct}><td>{s.return_pct}%</td><td className="r num">{when(s.months)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          </Disclosure>

          <Disclosure className="card" title="How this works">
            <ul className="small muted fire-how">
              <li>FIRE number = a year of expenses ÷ withdrawal rate. At {res.inputs.swr_pct}% you spend that share of the pot each year.</li>
              <li>Growth is the expected return minus inflation, so everything stays in today&apos;s rupees.</li>
              <li>Each month the pot grows, then your saving is added. Saving is assumed to rise with inflation.</li>
              <li>Expenses and saving default to the average of your last full months. Transfers are left out.</li>
            </ul>
          </Disclosure>
          {disclaimer.map((n) => <p className="small muted" key={n}>{n}</p>)}
        </>
      )}
    </div>
  );
}

export default Fire;
