import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { API_BASE, inr, inrExact, fullDate, shortDate, shiftMonth, pctLabel } from "./api";
import { monthRange, lastMonthsRange, financialYear } from "./reportRange";
import { SpendBars, IncomeSpendBars, StackedBars } from "./ReportCharts.jsx";
import { SERIES_COLORS } from "./chartColors.js";
import ProgressBar from "./ProgressBar";

const MODES = [
  { key: "month", label: "Month" },
  { key: "3m", label: "Last 3 months" },
  { key: "fy", label: "Financial year" },
  { key: "custom", label: "Custom" },
];

function Change({ pct, goodWhenDown = true }) {
  if (pct === null || pct === undefined) return null;
  if (Math.abs(pct) < 0.5) return <span className="chip">no change</span>;
  const up = pct > 0;
  const good = goodWhenDown ? !up : up;
  return <span className={`pill ${good ? "good" : "bad"}`}>{up ? "▲" : "▼"} {pctLabel(pct)}</span>;
}

function Backend({ error }) {
  if (!error) return null;
  return (
    <div className="card empty">
      <h3>Can&apos;t reach the backend</h3>
      <p>Make sure the FastAPI server is running on port 8000, then refresh.</p>
    </div>
  );
}

// ---------------------------------------------------------------- summary tab

function Summary() {
  const [mode, setMode] = useState("month");
  const [month, setMonth] = useState(null);
  const [meta, setMeta] = useState(null);
  const [custom, setCustom] = useState({ start: "", end: "" });
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);

  let range = null;
  if (mode === "month" && month) range = monthRange(month);
  if (mode === "3m" && meta?.last) range = lastMonthsRange(meta.last.slice(0, 7), 3);
  if (mode === "fy" && meta?.last) range = financialYear(meta.last);
  if (mode === "custom" && custom.start && custom.end && custom.start <= custom.end) range = custom;
  const key = range ? `${range.start}|${range.end}` : mode === "month" && !month ? "default" : "none";

  useEffect(() => {
    if (key === "none") return;
    let cancelled = false;
    const url = key === "default" ? `${API_BASE}/reports` : `${API_BASE}/reports?start=${key.split("|")[0]}&end=${key.split("|")[1]}`;
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error("bad response");
        return r.json();
      })
      .then((json) => {
        if (cancelled) return;
        setData(json);
        setError(false);
        setMeta(json.data_range);
        if (key === "default") setMonth(json.period.start.slice(0, 7));
      })
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (error) return <Backend error />;
  if (!data) return <p className="muted">Loading…</p>;

  const firstMonth = meta?.first?.slice(0, 7);
  const lastMonth = meta?.last?.slice(0, 7);
  const t = data.totals;
  const exportQuery = `start=${data.period.start}&end=${data.period.end}`;
  const compareLabel = data.prev_has_data ? `vs the ${data.period.days} days before` : "";

  return (
    <div className="stack">
      <div className="card report-controls no-print">
        <div className="seg" style={{ alignSelf: "flex-start", flexWrap: "wrap" }}>
          {MODES.map((m) => (
            <button key={m.key} className={mode === m.key ? "on" : ""} onClick={() => setMode(m.key)}>{m.label}</button>
          ))}
        </div>
        {mode === "month" && month && (
          <div className="month-switch">
            <button disabled={!firstMonth || month <= firstMonth} onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</button>
            <strong>{data.period.label}</strong>
            <button disabled={!lastMonth || month >= lastMonth} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</button>
          </div>
        )}
        {mode === "custom" && (
          <div className="field-row" style={{ maxWidth: 420 }}>
            <label className="field">
              <span>From</span>
              <input className="input" type="date" value={custom.start} onChange={(e) => setCustom({ ...custom, start: e.target.value })} />
            </label>
            <label className="field">
              <span>To</span>
              <input className="input" type="date" value={custom.end} onChange={(e) => setCustom({ ...custom, end: e.target.value })} />
            </label>
          </div>
        )}
        {mode === "custom" && !range && <p className="small muted">Pick a start and an end date (the start must not be after the end).</p>}
      </div>

      {data.notes.map((n) => <div className="notice warn" key={n}>{n}</div>)}

      <div className="print-only report-title">
        <h2>Finance report: {data.period.label}</h2>
        <p>{fullDate(data.period.start)} to {fullDate(data.period.end)} · {data.period.days} days</p>
      </div>

      <div className="report-period">
        <div>
          <div className="medium">{data.period.label}</div>
          <p className="small muted">{fullDate(data.period.start)} to {fullDate(data.period.end)} · {data.period.days} day{data.period.days === 1 ? "" : "s"} {compareLabel && `· ${compareLabel}`}</p>
        </div>
        <div className="btn-row no-print" style={{ margin: 0 }}>
          <a className="btn" href={`${API_BASE}/reports/export?${exportQuery}&kind=transactions`}>Transactions CSV</a>
          <a className="btn" href={`${API_BASE}/reports/export?${exportQuery}&kind=summary`}>Summary CSV</a>
          <button className="btn btn-primary" onClick={() => window.print()}>Save as PDF</button>
        </div>
      </div>

      {!data.has_data ? (
        <div className="card empty">
          <h3>Nothing in this period</h3>
          <p>No income or spending was recorded between these dates. Try another range, or <Link to="/import" style={{ color: "var(--accent)", fontWeight: 600 }}>import a newer statement</Link>.</p>
        </div>
      ) : (
        <>
          <div className="grid-4 report-stats">
            <div className="card">
              <div className="card-title"><span>Income</span><Change pct={t.income_change_pct} goodWhenDown={false} /></div>
              <div className="big num pos">{inr(t.income)}</div>
            </div>
            <div className="card">
              <div className="card-title"><span>Spent</span><Change pct={t.spend_change_pct} /></div>
              <div className="big num">{inr(t.spend)}</div>
              <p className="small muted" style={{ marginTop: 4 }}>about {inr(t.avg_per_day)} a day · {t.txn_count} payments</p>
            </div>
            <div className="card">
              <div className="card-title"><span>Saved</span></div>
              <div className={`big num ${t.saved >= 0 ? "pos" : "neg"}`}>{t.saved >= 0 ? inr(t.saved) : `−${inr(-t.saved)}`}</div>
              <p className="small muted" style={{ marginTop: 4 }}>
                {t.savings_rate === null ? "no income, so no rate" : `${t.savings_rate}% of income`}
              </p>
            </div>
          </div>

          {data.insights.length > 0 && (
            <div className="insights">
              {data.insights.map((i) => (
                <div className="insight" key={i.text}>
                  <i className={`dot ${i.tone}`} />
                  <span className="small">{i.text}</span>
                </div>
              ))}
            </div>
          )}

          <div className="card">
            <div className="card-title"><span>{data.chart.unit === "day" ? "Spending each day" : "Spending each month"}</span></div>
            <SpendBars points={data.chart.points} unit={data.chart.unit} />
            {data.busiest_day && (
              <p className="small muted" style={{ marginTop: 8 }}>
                Busiest day: {fullDate(data.busiest_day.date)}, {inr(data.busiest_day.amount)}
              </p>
            )}
          </div>

          <div className="card">
            <div className="card-title"><span>Where it went</span><span className="muted">{data.categories.length} categories</span></div>
            <div className="cat-list">
              {data.categories.map((c) => (
                <div className="cat-row" key={c.name}>
                  <div className="cat-top">
                    <span className="title">{c.name}</span>
                    <span className="num"><b>{inr(c.amount)}</b> <span className="muted small">{c.pct}%</span></span>
                  </div>
                  <ProgressBar pct={c.pct} status="ok" small />
                  {c.change_pct !== null && c.prev_amount > 0 && (
                    <div className="small muted cat-change">
                      <Change pct={c.change_pct} /> {inr(c.prev_amount)} before
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-title"><span>Top merchants</span></div>
              {data.merchants.length === 0 ? <p className="small muted">No payments have a merchant name yet.</p> : (
                <div className="rows">
                  {data.merchants.map((m) => (
                    <div className="row" key={m.name}>
                      <div className="main">
                        <div className="title">{m.name}</div>
                        <div className="sub">{m.count} payment{m.count === 1 ? "" : "s"}</div>
                      </div>
                      <div className="amt num">{inr(m.amount)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="card">
              <div className="card-title"><span>Biggest payments</span></div>
              <div className="rows">
                {data.biggest.map((b, i) => (
                  <div className="row" key={`${b.date}-${i}`}>
                    <div className="main">
                      <div className="title">{b.name || "Payment"}</div>
                      <div className="sub">{shortDate(b.date)} · {b.category}</div>
                    </div>
                    <div className="amt num">{inrExact(b.amount)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {data.income_sources.length > 0 && (
            <div className="card">
              <div className="card-title"><span>Where the money came from</span></div>
              <div className="rows">
                {data.income_sources.map((s) => (
                  <div className="row" key={s.name}>
                    <div className="main"><div className="title">{s.name}</div></div>
                    <div className="amt num pos">{inr(s.amount)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <p className="small muted">Transfers between your own accounts are left out. Refunds count as income. Split payments are counted by their parts.</p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- trends tab

function Trends() {
  const [months, setMonths] = useState(6);
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/reports/trends?months=${months}`)
      .then((r) => {
        if (!r.ok) throw new Error("bad response");
        return r.json();
      })
      .then((json) => {
        if (!cancelled) {
          setData(json);
          setError(false);
        }
      })
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [months]);

  if (error) return <Backend error />;
  if (!data) return <p className="muted">Loading…</p>;
  if (!data.has_data) {
    return (
      <div className="card empty">
        <h3>No data yet</h3>
        <p><Link to="/import" style={{ color: "var(--accent)", fontWeight: 600 }}>Import a bank statement</Link> to see how your spending moves month to month.</p>
      </div>
    );
  }

  const { summary, movers } = data;
  const partial = data.months.filter((m) => m.partial);

  return (
    <div className="stack">
      <div className="seg no-print" style={{ alignSelf: "flex-start" }}>
        {[6, 12].map((n) => (
          <button key={n} className={months === n ? "on" : ""} onClick={() => setMonths(n)}>Last {n} months</button>
        ))}
      </div>

      {data.months.length < 2 && <div className="notice">There is only one month of data so far, so there is no trend to draw yet.</div>}

      {summary && (
        <div className="grid-4 report-stats">
          <div className="card">
            <div className="card-title">Average income</div>
            <div className="big num pos">{inr(summary.avg_income)}</div>
            <p className="small muted" style={{ marginTop: 4 }}>a month, over {summary.months_counted} full month{summary.months_counted === 1 ? "" : "s"}</p>
          </div>
          <div className="card">
            <div className="card-title">Average spending</div>
            <div className="big num">{inr(summary.avg_spend)}</div>
            <p className="small muted" style={{ marginTop: 4 }}>highest in {summary.highest_spend_month}, lowest in {summary.lowest_spend_month}</p>
          </div>
          <div className="card">
            <div className="card-title">Average saved</div>
            <div className={`big num ${summary.avg_saved >= 0 ? "pos" : "neg"}`}>{summary.avg_saved >= 0 ? inr(summary.avg_saved) : `−${inr(-summary.avg_saved)}`}</div>
            {summary.best_month && <p className="small muted" style={{ marginTop: 4 }}>best savings rate in {summary.best_month}</p>}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title"><span>Income and spending</span></div>
        <IncomeSpendBars months={data.months} />
        <div className="legend small muted" style={{ marginTop: 8 }}>
          <span><i className="dot" style={{ background: "var(--c3)" }} />Income</span>
          <span><i className="dot" style={{ background: "var(--c1)" }} />Spending</span>
          {partial.length > 0 && <span>Faded: {partial.map((m) => m.label).join(", ")} is not a full month</span>}
        </div>
      </div>

      <div className="card">
        <div className="card-title"><span>Spending by category</span></div>
        <StackedBars months={data.months} series={data.categories} />
        <div className="legend small" style={{ marginTop: 8 }}>
          {data.categories.map((s, i) => (
            <span key={s.name}><i className="dot" style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }} />{s.name}</span>
          ))}
        </div>
      </div>

      {movers.length > 0 && (
        <div className="card">
          <div className="card-title"><span>What changed in {movers[0].month}</span></div>
          <div className="rows">
            {movers.map((m) => (
              <div className="row" key={m.name}>
                <div className="main">
                  <div className="title">{m.name}</div>
                  <div className="sub">usually about {inr(m.average)} a month</div>
                </div>
                <div className="amt num">{inr(m.now)} <Change pct={m.change_pct} /></div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title"><span>Month by month</span></div>
        <div className="table-wrap">
          <table className="txns compact">
            <thead>
              <tr><th>Month</th><th className="r">Income</th><th className="r">Spent</th><th className="r">Saved</th><th className="r">Rate</th></tr>
            </thead>
            <tbody>
              {[...data.months].reverse().map((m) => (
                <tr key={m.month}>
                  <td>{m.label}{m.partial && <span className="chip" style={{ marginLeft: 6 }}>partial</span>}</td>
                  <td className="r num">{inr(m.income)}</td>
                  <td className="r num">{inr(m.spend)}</td>
                  <td className={`r num ${m.saved >= 0 ? "" : "neg"}`}>{m.saved >= 0 ? inr(m.saved) : `−${inr(-m.saved)}`}</td>
                  <td className="r num">{m.savings_rate === null ? "-" : `${m.savings_rate}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Reports() {
  const [tab, setTab] = useState("summary");
  return (
    <div className="stack">
      <div className="page-head no-print">
        <h1>Reports</h1>
      </div>
      <div className="seg no-print" style={{ alignSelf: "flex-start" }}>
        <button className={tab === "summary" ? "on" : ""} onClick={() => setTab("summary")}>Summary</button>
        <button className={tab === "trends" ? "on" : ""} onClick={() => setTab("trends")}>Trends</button>
      </div>
      {tab === "summary" ? <Summary /> : <Trends />}
    </div>
  );
}

export default Reports;
