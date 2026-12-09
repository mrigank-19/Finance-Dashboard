import { useState, useId } from "react";
import { inr, fullDate, shortDate } from "./api";

// Line chart over dates with a soft area, an optional dashed second line, and a hover read-out.
// points: [{ date: "2026-11-05", value: 123, invested?: 100 }]
function TrendChart({ points, showInvested = false }) {
  const [hover, setHover] = useState(null);
  const gradient = useId();
  if (points.length < 2) return null;

  const W = 600;
  const H = 190;
  const t = (p) => new Date(p.date).getTime();
  const t0 = t(points[0]);
  const span = Math.max(1, t(points[points.length - 1]) - t0);
  const xs = points.map((p) => ((t(p) - t0) / span) * W);

  const all = points.flatMap((p) => [p.value, showInvested && p.invested != null ? p.invested : null]).filter((v) => v !== null);
  const min = Math.min(...all);
  const max = Math.max(...all);
  const room = (max - min || Math.abs(max) * 0.1 || 1) * 0.12;
  const lo = min >= 0 ? Math.max(0, min - room) : min - room;
  const hi = max + room;
  const y = (v) => H - 6 - ((v - lo) / (hi - lo)) * (H - 18);

  const line = (get) => {
    let d = "";
    points.forEach((p, i) => {
      const v = get(p);
      if (v === null || v === undefined) return;
      d += `${d === "" ? "M" : "L"}${xs[i].toFixed(1)},${y(v).toFixed(1)} `;
    });
    return d;
  };
  const main = line((p) => p.value);
  const area = `${main} L${xs[xs.length - 1].toFixed(1)},${H} L${xs[0].toFixed(1)},${H} Z`;

  const move = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    xs.forEach((px, i) => {
      if (Math.abs(px - x) < Math.abs(xs[best] - x)) best = i;
    });
    setHover(best);
  };

  const active = hover !== null ? points[hover] : null;

  return (
    <div className="trend">
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H + 24}`}
        role="img"
        aria-label="Trend over time"
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1="0" y1={H} x2={W} y2={H} stroke="var(--border)" />
        <path className="fade-in" d={area} fill={`url(#${gradient})`} />
        {showInvested && (
          <path d={line((p) => p.invested)} fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="5 5" opacity="0.8" />
        )}
        <path className="draw" pathLength="1" d={main} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p, i) => (points.length <= 40 ? <circle key={p.date} cx={xs[i]} cy={y(p.value)} r="3.5" fill="var(--accent)" /> : null))}
        {active && (
          <>
            <line x1={xs[hover]} x2={xs[hover]} y1="0" y2={H} stroke="var(--muted)" strokeDasharray="3 3" opacity="0.6" />
            <circle cx={xs[hover]} cy={y(active.value)} r="6" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />
          </>
        )}
        <text x="0" y={H + 19} fontSize="12" fill="var(--muted)">{shortDate(points[0].date)}</text>
        <text x={W} y={H + 19} fontSize="12" fill="var(--muted)" textAnchor="end">{shortDate(points[points.length - 1].date)}</text>
      </svg>
      {active && (
        <div className="tip" style={{ left: `${Math.min(82, Math.max(18, (xs[hover] / W) * 100))}%` }}>
          <b>{fullDate(active.date)}</b>
          <span className="num">{inr(active.value)}</span>
          {showInvested && active.invested != null && (
            <span className="muted num">
              Invested {inr(active.invested)} · {active.value - active.invested >= 0 ? "+" : "−"}{inr(Math.abs(active.value - active.invested))}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default TrendChart;
