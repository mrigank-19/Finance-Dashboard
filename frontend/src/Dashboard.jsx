import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { API_BASE, inr, inrExact, shortDate, fullDate, shiftMonth, daysLabel, displayName, pctLabel } from "./api";
import Disclosure from "./Disclosure.jsx";
import Highlights from "./Highlights.jsx";
import ProgressBar from "./ProgressBar";
import ScoreRing from "./ScoreRing";
import { bandColor } from "./health.js";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
import { readVisit, saveVisit, readCard, writeCard, describeVisit } from "./lastVisit.js";
const COLORS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];

function Sparkline({ points }) {
  if (points.length < 2) return null;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const path = points
    .map((p, i) => {
      const x = (i / (points.length - 1)) * 220;
      const y = 56 - ((p.value - min) / span) * 48;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg className="spark" viewBox="0 0 220 64" preserveAspectRatio="none">
      <path className="draw" pathLength="1" d={path} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// cumulative spend through the month: this month (solid) vs last month (dashed)
function SpendChart({ current, previous }) {
  const W = 600;
  const H = 170;
  const days = Math.max(current.length, previous.length);
  const top = Math.max(1, ...current.filter((v) => v !== null), ...previous.filter((v) => v !== null));

  const toPath = (series) => {
    let d = "";
    series.forEach((v, i) => {
      if (v === null) return;
      const x = days === 1 ? 0 : (i / (days - 1)) * W;
      const y = H - 6 - (v / top) * (H - 16);
      d += `${d === "" ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)} `;
    });
    return d;
  };

  const lastIndex = current.reduce((acc, v, i) => (v !== null ? i : acc), -1);
  const lastX = days === 1 ? 0 : (lastIndex / (days - 1)) * W;
  const lastY = lastIndex >= 0 ? H - 6 - (current[lastIndex] / top) * (H - 16) : 0;

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label="Cumulative spend this month versus last month">
      <line x1="0" y1={H} x2={W} y2={H} stroke="var(--border)" />
      <path d={toPath(previous)} fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="5 5" opacity="0.7" />
      <path className="draw" pathLength="1" d={toPath(current)} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {lastIndex >= 0 && <circle cx={lastX} cy={lastY} r="5" fill="var(--accent)" />}
      <text x="0" y={H + 18} fontSize="14" fill="var(--muted)">1</text>
      <text x={W / 2} y={H + 18} fontSize="14" fill="var(--muted)" textAnchor="middle">{Math.round(days / 2)}</text>
      <text x={W} y={H + 18} fontSize="14" fill="var(--muted)" textAnchor="end">{days}</text>
    </svg>
  );
}

// Compares this visit with the last one. The card is worked out once per browser session, so it stays
// put if you wander off and come back, and it goes away for good when dismissed.
function rememberVisit(json) {
  const ids = json.recent.map((t) => t.transaction_id);
  const prev = readVisit();
  const now = { at: Date.now(), networth: json.net_worth.total, latestId: ids.length ? Math.max(...ids) : 0, newCount: 0 };
  if (prev) now.newCount = ids.filter((id) => id > prev.latestId).length;
  const stored = readCard();
  let card = null;
  if (stored && stored !== "none") {
    try { card = JSON.parse(stored); } catch { card = null; }
  } else if (!stored) {
    card = describeVisit(prev, now, ids.length);
    writeCard(card ? JSON.stringify(card) : "none");
  }
  saveVisit({ at: now.at, networth: now.networth, latestId: now.latestId });
  return card;
}

function Dashboard() {
  const [month, setMonth] = useState(null); // null = let the backend pick the latest month
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [since, setSince] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const query = month ? `?month=${month}` : "";
    fetch(`${API_BASE}/dashboard${query}`)
      .then((res) => {
        if (!res.ok) throw new Error("bad response");
        return res.json();
      })
      .then((json) => {
        if (!cancelled) {
          setData(json);
          setError(false);
          if (!month) setSince(rememberVisit(json));
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [month]);

  if (error) {
    return (
      <div className="card empty">
        <h3>Can&apos;t reach the backend</h3>
        <p>Make sure the FastAPI server is running on port 8000, then refresh.</p>
      </div>
    );
  }
  if (!data) return <Loading label="Adding up your month" />;

  const { net_worth: nw, spend, accounts } = data;
  const noAccounts = accounts.length === 0;
  const assets = nw.cash + nw.investments;
  const investPct = assets > 0 ? Math.max(0, Math.min(100, (nw.investments / assets) * 100)) : 0;
  const stale = data.stale_days > 7;

  // Everything that used to be its own banner now lives in one short list.
  const worth = [];
  if (stale) worth.push({ tone: "warn", text: `Your data goes up to ${fullDate(data.data_through)} (${data.stale_days} days ago).`, to: "/import", cta: "Import" });
  if (data.idle) worth.push({
    tone: "info",
    text: `${inr(data.idle.idle_total)} idle in ${data.idle.account_name}. ${data.idle.better_use ? `Paying down ${data.idle.better_use.name} (${data.idle.better_use.rate}%) may beat investing it.` : `A liquid fund could earn about ${inr(data.idle.yearly_gain)} more a year.`}`,
    to: "/goals?tab=idle", cta: "See options",
  });
  if (data.goals && data.goals.behind > 0) worth.push({ tone: "warn", text: `${data.goals.behind} of your ${data.goals.count} goals ${data.goals.behind === 1 ? "is" : "are"} behind schedule.`, to: "/goals", cta: "Review" });
  data.insights.forEach((i) => worth.push({ tone: i.tone, text: i.text }));

  const topLine = data.top_categories.slice(0, 2).map((c) => `${c.name} ${c.pct}%`).join(", ");

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Overview</h1>
        <div className="month-switch">
          <button disabled={!data.has_prev} onClick={() => setMonth(shiftMonth(data.month, -1))} aria-label="Previous month">‹</button>
          <strong>{data.month_label}</strong>
          <button disabled={!data.has_next} onClick={() => setMonth(shiftMonth(data.month, 1))} aria-label="Next month">›</button>
        </div>
      </div>

      {since && (
        <div className="since" role="status">
          <span>
            Since you were last here ({since.when}):{" "}
            {since.lines.map((l, i) => (
              <span key={l.kind}>
                {i > 0 && " · "}
                {l.kind === "networth"
                  ? <>net worth <b className={l.diff > 0 ? "pos" : "neg"}>{l.diff > 0 ? "up" : "down"} {inr(Math.abs(l.diff))}</b></>
                  : <><b>{l.count}{l.more ? "+" : ""}</b> new transaction{l.count === 1 ? "" : "s"}</>}
              </span>
            ))}
          </span>
          <button type="button" aria-label="Dismiss" onClick={() => { writeCard("none"); setSince(null); }}>×</button>
        </div>
      )}

      {noAccounts && (
        <div className="card empty">
          <h3>Nothing here yet</h3>
          <p>
            <Link to="/import" style={{ color: "var(--accent)", fontWeight: 600 }}>Import a bank statement</Link> to see your money.
          </p>
        </div>
      )}

      {!noAccounts && (
        <>
          <div className="card hero">
            <div className="nw-top">
              <div>
                <div className="hero-label">Net worth <Link to="/net-worth">Details</Link></div>
                <div className="big num"><CountUp value={nw.total} /></div>
                <p className="small muted" style={{ marginTop: 8 }}>
                  {nw.invested > 0 && (
                    <>
                      Investments{" "}
                      <span className={`num ${nw.gain >= 0 ? "pos" : "neg"}`}>
                        {nw.gain >= 0 ? "+" : "−"}{inr(Math.abs(nw.gain))}{nw.gain_pct !== null && ` (${nw.gain_pct}%)`}
                      </span>
                    </>
                  )}
                  {nw.invested > 0 && nw.liabilities > 0 && " · "}
                  {nw.liabilities > 0 && (
                    <>after <Link to={nw.loan_debt > 0 ? "/loans" : "/loans?tab=cards"} style={{ color: "var(--accent)", fontWeight: 600 }}>{inr(nw.liabilities)} of {nw.card_debt > 0 && nw.loan_debt > 0 ? "debt" : nw.card_debt > 0 ? "card debt" : "loans"}</Link></>
                  )}
                </p>
              </div>
              <Sparkline points={data.net_worth_history} />
            </div>
            <div className="split-bar">
              <i style={{ width: `${100 - investPct}%`, background: "var(--c2)" }} />
              <i style={{ width: `${investPct}%`, background: "var(--c1)" }} />
            </div>
            <div className="legend small">
              <span><i className="dot" style={{ background: "var(--c2)" }} />Cash <b className="num">{inr(nw.cash)}</b></span>
              <span><i className="dot" style={{ background: "var(--c1)" }} />Investments <b className="num">{inr(nw.investments)}</b></span>
            </div>
            <Disclosure className="disc-flat" title={`${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}`} summary={accounts.map((a) => a.account_name).join(", ")}>
              <div className="rows">
                {accounts.map((a) => (
                  <div className="row" key={a.account_id}>
                    <div className="main">
                      <div className="title">{a.account_name}</div>
                      <div className="sub">{a.account_type?.replace("_", " ")}</div>
                    </div>
                    <div className="amt num">{a.balance_known ? inr(a.balance) : <span className="small muted">Re-import to sync</span>}</div>
                  </div>
                ))}
              </div>
            </Disclosure>
          </div>

          <Highlights items={worth} />

          <div className="grid-2">
            <div className="card">
              <div className="card-title">
                <span>Spent in {data.month_label}</span>
                {spend.change_pct !== null && (
                  <span className={`pill ${spend.change_pct > 0 ? "bad" : "good"}`}>
                    {spend.change_pct > 0 ? "▲" : "▼"} {pctLabel(spend.change_pct)} vs last month
                  </span>
                )}
              </div>
              <div className="big num"><CountUp value={spend.spent} /></div>
              <p className="small muted" style={{ marginTop: 6 }}>
                {spend.partial
                  ? `Through ${shortDate(`${data.month}-${String(spend.through_day).padStart(2, "0")}`)}, against ${inr(spend.prev_spent)} for the same days last month`
                  : spend.prev_spent_full > 0
                    ? `Last month: ${inr(spend.prev_spent_full)}`
                    : "Excludes transfers and investments"}
              </p>
              <SpendChart current={spend.current_series} previous={spend.previous_series} />
              <div className="stats">
                <div><span>Income</span><b className="num pos">{inr(spend.income)}</b></div>
                <div><span>Saved</span><b className={`num ${spend.saved >= 0 ? "pos" : "neg"}`}>{spend.saved < 0 ? "−" : ""}{inr(Math.abs(spend.saved))}</b></div>
              </div>
              {data.top_categories.length > 0 && (
                <Disclosure className="disc-flat" title="Where it went" summary={topLine}>
                  <div className="bars">
                    {data.top_categories.map((c, i) => (
                      <div key={c.name}>
                        <div className="bar-head">
                          <span>{c.name}</span>
                          <span className="num">{inr(c.amount)} <span className="muted small">· {c.pct}%</span></span>
                        </div>
                        <div className="bar"><i style={{ width: `${c.pct}%`, background: COLORS[i % COLORS.length] }} /></div>
                      </div>
                    ))}
                  </div>
                </Disclosure>
              )}
            </div>

            <div className="stack">
              {data.health && (
                <Link to="/health" className="card health-card">
                  <ScoreRing score={data.health.score} size={84} />
                  <div className="health-card-body">
                    <div className="card-title" style={{ marginBottom: 4 }}>
                      <span>Financial health</span>
                      <span style={{ color: bandColor(data.health.score), fontWeight: 700 }}>{data.health.band}</span>
                    </div>
                    <p className="small muted">{data.health.focus ? data.health.focus.tip : "Tap for the full breakdown."}</p>
                  </div>
                </Link>
              )}

              {data.budgets && (
                <Link to="/budgets" className="card">
                  <div className="card-title">
                    <span>Budgets</span>
                    {data.budgets.over_count > 0 ? (
                      <span className="pill bad">{data.budgets.over_count} over</span>
                    ) : data.budgets.warn_count > 0 ? (
                      <span className="pill warn">{data.budgets.warn_count} close</span>
                    ) : (
                      <span className="pill good">On track</span>
                    )}
                  </div>
                  <p className="num" style={{ marginBottom: 8 }}>
                    <b>{inr(data.budgets.spent)}</b> <span className="muted">of {inr(data.budgets.budgeted)}</span>
                  </p>
                  <ProgressBar pct={data.budgets.pct} status={data.budgets.status} />
                </Link>
              )}

              {data.goals && (
                <Link to="/goals" className="card goals-card">
                  <div className="card-title"><span>Goals</span></div>
                  <div className="goals-mini">
                    {data.goals.goals.slice(0, 3).map((g) => (
                      <div key={g.goal_id}>
                        <div className="goals-mini-top">
                          <span className="title">{g.name}</span>
                          <span className="small muted num">
                            {g.status === "done" ? "Reached" : g.required_monthly ? `${inr(g.required_monthly)} / month` : inr(g.saved)}
                          </span>
                        </div>
                        <ProgressBar pct={g.progress_pct} status={g.status === "behind" ? "warn" : g.status === "overdue" ? "over" : "ok"} small />
                      </div>
                    ))}
                  </div>
                </Link>
              )}
            </div>
          </div>

          <Activity recent={data.recent.slice(0, 5)} upcoming={data.upcoming.slice(0, 4)} stale={stale} />
        </>
      )}
    </div>
  );
}

// One card, two views: what just happened and what is about to.
function Activity({ recent, upcoming, stale }) {
  const [view, setView] = useState("recent");
  return (
    <div className="card">
      <div className="card-title">
        <span className="seg" role="tablist">
          <button role="tab" aria-selected={view === "recent"} className={view === "recent" ? "on" : ""} onClick={() => setView("recent")}>Recent</button>
          <button role="tab" aria-selected={view === "coming"} className={view === "coming" ? "on" : ""} onClick={() => setView("coming")}>Coming up</button>
        </span>
        {view === "recent" ? <Link to="/transactions">View all</Link> : <Link to="/recurring">All recurring</Link>}
      </div>
      {view === "recent" ? (
        <div className="rows">
          {recent.map((t) => (
            <div className="row" key={t.transaction_id}>
              <div className="main">
                <div className="title">{displayName(t)}</div>
                <div className="sub">{shortDate(t.transaction_date)} · {t.category_name || "Uncategorised"}</div>
              </div>
              <div className={`amt num ${t.txn_type === "credit" ? "pos" : ""}`}>{t.txn_type === "credit" ? "+" : "−"}{inrExact(t.amount)}</div>
            </div>
          ))}
        </div>
      ) : upcoming.length === 0 ? (
        <p className="muted">No recurring payments detected in the next 30 days.</p>
      ) : (
        <div className="rows">
          {upcoming.map((u) => (
            <div className="row" key={`${u.merchant}-${u.account_id}`}>
              <div className="main">
                <div className="title">{u.merchant}</div>
                <div className="sub">
                  {u.days_until < 0 ? "Due " : "Next "}
                  {stale ? shortDate(u.next_expected) : `${daysLabel(u.days_until)} (${shortDate(u.next_expected)})`} · {u.frequency}
                </div>
              </div>
              <div className="amt num">{u.fixed_amount ? "" : "~"}{inr(u.amount)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default Dashboard;
