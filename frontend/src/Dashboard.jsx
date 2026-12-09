import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { API_BASE, inr, inrExact, shortDate, shiftMonth, daysLabel, displayName, pctLabel } from "./api";
import StaleNotice from "./StaleNotice";
import ProgressBar from "./ProgressBar";
import ScoreRing from "./ScoreRing";
import { bandColor, pointsStatus } from "./health.js";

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
      <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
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
      <path d={toPath(current)} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {lastIndex >= 0 && <circle cx={lastX} cy={lastY} r="5" fill="var(--accent)" />}
      <text x="0" y={H + 18} fontSize="14" fill="var(--muted)">1</text>
      <text x={W / 2} y={H + 18} fontSize="14" fill="var(--muted)" textAnchor="middle">{Math.round(days / 2)}</text>
      <text x={W} y={H + 18} fontSize="14" fill="var(--muted)" textAnchor="end">{days}</text>
    </svg>
  );
}

function Dashboard() {
  const [month, setMonth] = useState(null); // null = let the backend pick the latest month
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);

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
  if (!data) return <p className="muted">Loading…</p>;

  const { net_worth: nw, spend, accounts } = data;
  const noAccounts = accounts.length === 0;
  const assets = nw.cash + nw.investments;
  const investPct = assets > 0 ? Math.max(0, Math.min(100, (nw.investments / assets) * 100)) : 0;
  const stale = data.stale_days > 7;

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

      <StaleNotice dataThrough={data.data_through} staleDays={data.stale_days} />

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
          {data.health && (
            <Link to="/health" className="card health-card">
              <ScoreRing score={data.health.score} size={104} />
              <div className="health-card-body">
                <div className="card-title" style={{ marginBottom: 4 }}>
                  <span>Financial health</span>
                  <span style={{ color: bandColor(data.health.score), textTransform: "none", letterSpacing: 0, fontWeight: 700 }}>{data.health.band}</span>
                </div>
                <div className="mini-factors">
                  {data.health.factors.map((f) => (
                    <div key={f.key} title={f.points === null ? "Not enough data yet" : `${f.points} of ${f.max}`}>
                      <span className="small muted">{f.label}</span>
                      {f.points === null
                        ? <span className="small muted">no data</span>
                        : <ProgressBar pct={(f.points / f.max) * 100} status={pointsStatus(f.points, f.max)} small />}
                    </div>
                  ))}
                </div>
                {data.health.focus
                  ? <p className="small muted" style={{ marginTop: 10 }}>{data.health.focus.tip}</p>
                  : <p className="small muted" style={{ marginTop: 10 }}>Tap for the full breakdown.</p>}
              </div>
            </Link>
          )}

          {data.idle && (
            <Link to="/goals?tab=idle" className="card idle-banner">
              <div className="idle-banner-icon">₹</div>
              <div>
                <div style={{ fontWeight: 650 }}>
                  {inr(data.idle.idle_total)} idle in {data.idle.account_name}
                </div>
                <p className="small muted" style={{ marginTop: 2 }}>
                  Untouched for {data.idle.days}+ days.{" "}
                  {data.idle.better_use
                    ? `Paying down ${data.idle.better_use.name} (${data.idle.better_use.rate}%) may beat investing it.`
                    : `A liquid fund could earn about ${inr(data.idle.yearly_gain)} more over a year.`}
                </p>
              </div>
            </Link>
          )}

          <div className="card">
            <div className="nw-top">
              <div>
                <div className="card-title" style={{ marginBottom: 6, gap: 12 }}>
                  <span>Net worth</span>
                  <Link to="/net-worth">Details</Link>
                </div>
                <div className="big num">{inr(nw.total)}</div>
                {nw.liabilities > 0 && (
                  <p className="small muted" style={{ marginTop: 8 }}>
                    after <Link to={nw.loan_debt > 0 ? "/loans" : "/loans?tab=cards"} style={{ color: "var(--accent)", fontWeight: 600 }}>{inr(nw.liabilities)} of {nw.card_debt > 0 && nw.loan_debt > 0 ? "debt" : nw.card_debt > 0 ? "card debt" : "loans"}</Link>
                  </p>
                )}
                {nw.invested > 0 && (
                  <p className="small muted" style={{ marginTop: 8 }}>
                    Investments{" "}
                    <span className={`num ${nw.gain >= 0 ? "pos" : "neg"}`}>
                      {nw.gain >= 0 ? "+" : "−"}{inr(Math.abs(nw.gain))}
                      {nw.gain_pct !== null && ` (${nw.gain_pct}%)`}
                    </span>{" "}
                    on {inr(nw.invested)} invested
                  </p>
                )}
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
          </div>

          <div className="strip">
            {accounts.map((a) => (
              <div className="acct" key={a.account_id}>
                <div className="kind">{a.account_type?.replace("_", " ")}</div>
                <div className="name">{a.account_name}</div>
                {a.balance_known ? (
                  <div className="medium num">{inr(a.balance)}</div>
                ) : (
                  <div className="small muted">Re-import statement to sync balance</div>
                )}
              </div>
            ))}
          </div>

          {data.goals && (
            <Link to="/goals" className="card goals-card">
              <div className="card-title">
                <span>Goals</span>
                {data.goals.behind > 0
                  ? <span className="pill warn">{data.goals.behind} behind</span>
                  : <span className="muted">{data.goals.count}</span>}
              </div>
              <div className="goals-mini">
                {data.goals.goals.map((g) => (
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

          {data.insights.length > 0 && (
            <div className="grid-4">
              {data.insights.map((insight, i) => (
                <div className="insight" key={i}>
                  <i className={`dot ${insight.tone}`} />
                  <span className="small">{insight.text}</span>
                </div>
              ))}
            </div>
          )}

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
              <div className="big num">{inr(spend.spent)}</div>
              <p className="small muted" style={{ marginTop: 6 }}>
                {spend.partial
                  ? `Through ${shortDate(`${data.month}-${String(spend.through_day).padStart(2, "0")}`)} · compared with the same days last month (${inr(spend.prev_spent)})`
                  : spend.prev_spent_full > 0
                    ? `Last month: ${inr(spend.prev_spent_full)}`
                    : "Excludes transfers and investments"}
              </p>
              <SpendChart current={spend.current_series} previous={spend.previous_series} />
              <div className="legend small muted" style={{ marginTop: 8 }}>
                <span><i className="dot" style={{ background: "var(--accent)" }} />This month</span>
                <span><i className="dot" style={{ background: "var(--muted)", opacity: 0.6 }} />Last month</span>
              </div>
              <div className="stats">
                <div><span>Income</span><b className="num pos">{inr(spend.income)}</b></div>
                <div><span>Saved</span><b className={`num ${spend.saved >= 0 ? "pos" : "neg"}`}>{spend.saved < 0 ? "−" : ""}{inr(Math.abs(spend.saved))}</b></div>
                <div><span>Bills / month</span><b className="num">{inr(data.monthly_commitments)}</b></div>
              </div>
            </div>

            <div className="stack">
            <div className="card">
              <div className="card-title">Top categories</div>
              {data.top_categories.length === 0 ? (
                <p className="muted">No spending in this month.</p>
              ) : (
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
              )}
            </div>

              {data.budgets && (
                <div className="card">
                  <div className="card-title">
                    <span>Budgets</span>
                    <Link to="/budgets">Manage</Link>
                  </div>
                  <div className="bud-head" style={{ marginBottom: 8 }}>
                    <span className="num">
                      <b>{inr(data.budgets.spent)}</b> <span className="muted">of {inr(data.budgets.budgeted)}</span>
                    </span>
                    {data.budgets.over_count > 0 ? (
                      <span className="pill bad">{data.budgets.over_count} over</span>
                    ) : data.budgets.warn_count > 0 ? (
                      <span className="pill warn">{data.budgets.warn_count} close</span>
                    ) : (
                      <span className="pill good">On track</span>
                    )}
                  </div>
                  <ProgressBar pct={data.budgets.pct} status={data.budgets.status} />
                  <div className="mini-buds">
                    {data.budgets.top.map((t) => (
                      <div key={t.category}>
                        <div className="bar-head small">
                          <span>{t.category}</span>
                          <span className="num muted">{inr(t.spent)} / {inr(t.limit)}</span>
                        </div>
                        <ProgressBar pct={t.pct} status={t.status} small />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-title">
                <span>Coming up</span>
                <Link to="/recurring">All recurring</Link>
              </div>
              {data.upcoming.length === 0 ? (
                <p className="muted">No recurring payments detected in the next 30 days.</p>
              ) : (
                <div className="rows">
                  {data.upcoming.map((u) => (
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

            <div className="card">
              <div className="card-title">
                <span>Recent transactions</span>
                <Link to="/transactions">View all</Link>
              </div>
              <div className="rows">
                {data.recent.map((t) => (
                  <div className="row" key={t.transaction_id}>
                    <div className="main">
                      <div className="title">{displayName(t)}</div>
                      <div className="sub">{shortDate(t.transaction_date)} · {t.category_name || "Uncategorised"}</div>
                    </div>
                    <div className={`amt num ${t.txn_type === "credit" ? "pos" : ""}`}>
                      {t.txn_type === "credit" ? "+" : "−"}{inrExact(t.amount)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default Dashboard;
