import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { API_BASE, inr } from "./api";
import ProgressBar from "./ProgressBar";
import ScoreRing from "./ScoreRing";
import { bandColor, pointsStatus } from "./health.js";

// Score month by month. Needs two saved months before a line makes sense.
function ScoreTrend({ history }) {
  if (history.length < 2) return null;
  const W = 600;
  const H = 150;
  const xs = history.map((_, i) => (history.length === 1 ? W / 2 : 20 + (i / (history.length - 1)) * (W - 40)));
  const y = (v) => H - 8 - (v / 100) * (H - 20);
  const d = history.map((h, i) => `${i === 0 ? "M" : "L"}${xs[i].toFixed(1)},${y(h.score).toFixed(1)}`).join(" ");
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H + 26}`} role="img" aria-label="Health score by month">
      {[40, 60, 80].map((g) => (
        <line key={g} x1="0" x2={W} y1={y(g)} y2={y(g)} stroke="var(--border)" strokeDasharray="3 4" />
      ))}
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {history.map((h, i) => (
        <g key={h.month}>
          <title>{`${h.label}: ${h.score}`}</title>
          <circle cx={xs[i]} cy={y(h.score)} r="5" fill={bandColor(h.score)} stroke="var(--surface)" strokeWidth="2" />
          <text x={xs[i]} y={y(h.score) - 11} textAnchor="middle" fontSize="12" fontWeight="650" fill="var(--text)">{h.score}</text>
          {(history.length <= 8 || i % 2 === 0) && (
            <text x={xs[i]} y={H + 19} textAnchor="middle" fontSize="12" fill="var(--muted)">{h.label.split(" ")[0]}</text>
          )}
        </g>
      ))}
    </svg>
  );
}

function EmergencyFund({ fund }) {
  if (fund.months_covered === null) {
    return (
      <div className="card">
        <div className="card-title">Emergency fund</div>
        <p className="small muted">
          Once there are a few full months of spending in your data, this shows how many months your cash would last.
          You have {inr(fund.liquid)} in cash and deposits right now.
        </p>
      </div>
    );
  }
  const status = fund.status === "funded" ? "ok" : fund.status === "building" ? "warn" : "over";
  const markerAt = (fund.min_months / fund.full_months) * 100;
  return (
    <div className="card">
      <div className="card-title">
        <span>Emergency fund</span>
        <span className={`pill ${fund.status === "funded" ? "good" : fund.status === "building" ? "warn" : "bad"}`}>
          {fund.status === "funded" ? "Fully funded" : fund.status === "building" ? "Building" : "Below minimum"}
        </span>
      </div>
      <div className="big num">{fund.months_covered} <span className="muted small" style={{ fontWeight: 500, letterSpacing: 0 }}>months of spending covered</span></div>
      <div style={{ marginTop: 14 }}>
        <ProgressBar pct={fund.progress_pct} status={status} tick={markerAt} />
        <div className="fund-scale small muted">
          <span>0</span>
          <span style={{ left: `${markerAt}%` }}>{fund.min_months} mo minimum</span>
          <span>{fund.full_months} mo</span>
        </div>
      </div>
      <div className="stats" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <div><span>Cash and deposits</span><b className="num">{inr(fund.liquid)}</b></div>
        <div><span>Spent a month</span><b className="num">{inr(fund.avg_spend)}</b></div>
        <div><span>To {fund.full_months} months</span><b className="num">{fund.shortfall_full > 0 ? inr(fund.shortfall_full) : "Done"}</b></div>
      </div>
      <p className="small muted" style={{ marginTop: 14 }}>
        {fund.label}.
        {fund.shortfall_min > 0 && <> {inr(fund.shortfall_min)} more reaches the {fund.min_months}-month minimum
          {fund.months_to_min ? `, about ${fund.months_to_min} month${fund.months_to_min === 1 ? "" : "s"} at your recent spare money` : ""}.</>}
        {fund.of_which_fd > 0 && <> {inr(fund.of_which_fd)} of it is in fixed deposits, which can carry a penalty if you break them early.</>}
        {fund.balance_missing && <> A bank balance is missing, so this may be understated; re-upload your statement.</>}
      </p>
    </div>
  );
}

function Health() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch(`${API_BASE}/health`)
      .then((res) => {
        if (!res.ok) throw new Error("bad response");
        return res.json();
      })
      .then(setData)
      .catch(() => setError(true));
  }, []);

  if (error) {
    return (
      <div className="card empty">
        <h3>Can&apos;t reach the backend</h3>
        <p>Make sure the FastAPI server is running on port 8000, then refresh.</p>
      </div>
    );
  }
  if (!data) return <p className="muted">Loading…</p>;

  const { score, factors, change } = data;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <Link to="/" className="small muted">‹ Overview</Link>
          <h1>Financial health</h1>
        </div>
      </div>

      {score === null ? (
        <div className="card empty">
          <h3>Not enough data yet</h3>
          <p style={{ maxWidth: 440, margin: "0 auto" }}>
            The score needs at least one full month of income and spending.{" "}
            <Link to="/import" style={{ color: "var(--accent)", fontWeight: 600 }}>Import a bank statement</Link> to get started.
          </p>
        </div>
      ) : (
        <div className="card health-hero">
          <ScoreRing score={score} label="out of 100" />
          <div className="health-hero-text">
            <div className="band" style={{ color: bandColor(score) }}>{data.band}</div>
            <p className="small muted">
              {change
                ? `${change.points === 0 ? "No change" : `${change.points > 0 ? "Up" : "Down"} ${Math.abs(change.points)} point${Math.abs(change.points) === 1 ? "" : "s"}`} since ${change.since}. `
                : ""}
              Based on {data.factors_used} of 4 factors, using your last {data.flow.months} full month{data.flow.months === 1 ? "" : "s"}.
            </p>
            {data.focus && (
              <div className="insight" style={{ marginTop: 12 }}>
                <i className="dot info" />
                <span><b>Biggest gain:</b> {data.focus.tip}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title">What makes up the score</div>
        <div className="factors">
          {factors.map((f) => (
            <div className="factor" key={f.key}>
              <div className="factor-head">
                <b>{f.label}</b>
                <span className="num">
                  {f.available ? <><b>{f.points}</b> <span className="muted">/ {f.max}</span></> : <span className="muted">not counted</span>}
                </span>
              </div>
              {f.available && <ProgressBar pct={(f.points / f.max) * 100} status={pointsStatus(f.points, f.max)} small />}
              <p className="small muted">{f.detail}</p>
              {f.tip && <p className="small factor-tip">{f.tip}</p>}
            </div>
          ))}
        </div>
      </div>

      {data.emergency_fund && <EmergencyFund fund={data.emergency_fund} />}

      <div className="card">
        <div className="card-title">Month by month</div>
        {data.history.length >= 2 ? (
          <ScoreTrend history={data.history} />
        ) : (
          <p className="small muted">
            {data.history_ready
              ? "One score is saved each month, whenever you import or open this page. The line appears once there are two."
              : "Run backend/db/migration_stage7.sql in MySQL to start saving a score each month."}
          </p>
        )}
      </div>

      <div className="card">
        <div className="card-title">How it&apos;s worked out</div>
        <ul className="how small muted">
          <li><b>Savings rate:</b> income minus spending, as a share of income. 0% scores 0; 20% or more scores the full 25.</li>
          <li><b>Debt-to-income:</b> your loan EMIs as a share of income. 20% or less scores 25; 50% or more scores 0.</li>
          <li><b>Emergency fund:</b> months of spending your cash and deposits would cover. 6 months or more scores 25.</li>
          <li><b>Budget adherence:</b> how many of your category budgets you kept. Going over costs points gradually; 150% of a limit scores 0.</li>
        </ul>
        <p className="small muted" style={{ marginTop: 10 }}>
          Income and spending are averaged over your last 3 full months; transfers between your own accounts are ignored. A factor with no data yet is
          left out and the rest are scaled to 100. It is a rule-of-thumb gauge, not financial advice.
        </p>
      </div>
    </div>
  );
}

export default Health;
