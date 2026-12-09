import { useState, useId } from "react";
import { inr, fullDate, shortDate } from "./api";

// Balance owed over time: today's plan (grey) against the faster plan (accent).
// curve: [{ date, current, optimized }]
export function BalanceChart({ curve, showOptimized }) {
  const [hover, setHover] = useState(null);
  const gradient = useId();
  if (curve.length < 2) return null;

  const W = 600;
  const H = 190;
  const t = (p) => new Date(p.date).getTime();
  const t0 = t(curve[0]);
  const span = Math.max(1, t(curve[curve.length - 1]) - t0);
  const xs = curve.map((p) => ((t(p) - t0) / span) * W);
  const top = Math.max(1, curve[0].current);
  const y = (v) => H - 6 - (v / top) * (H - 18);
  const path = (get) => curve.map((p, i) => `${i === 0 ? "M" : "L"}${xs[i].toFixed(1)},${y(get(p)).toFixed(1)}`).join(" ");
  const opt = path((p) => p.optimized);
  const area = `${opt} L${xs[xs.length - 1].toFixed(1)},${H} L0,${H} Z`;

  const move = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    xs.forEach((px, i) => {
      if (Math.abs(px - x) < Math.abs(xs[best] - x)) best = i;
    });
    setHover(best);
  };
  const active = hover !== null ? curve[hover] : null;

  return (
    <div className="trend">
      <svg className="chart" viewBox={`0 0 ${W} ${H + 24}`} role="img" aria-label="Loan balance over time, today's plan against the faster plan"
           onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1="0" y1={H} x2={W} y2={H} stroke="var(--border)" />
        {showOptimized && <path d={area} fill={`url(#${gradient})`} />}
        <path className={showOptimized ? undefined : "draw"} pathLength={showOptimized ? undefined : "1"} d={path((p) => p.current)} fill="none" stroke="var(--muted)" strokeWidth="2.5" strokeDasharray={showOptimized ? "6 5" : undefined}
              strokeLinecap="round" strokeLinejoin="round" opacity={showOptimized ? 0.85 : 1} />
        {showOptimized && <path className="draw" pathLength="1" d={opt} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
        {active && (
          <>
            <line x1={xs[hover]} x2={xs[hover]} y1="0" y2={H} stroke="var(--muted)" strokeDasharray="3 3" opacity="0.6" />
            <circle cx={xs[hover]} cy={y(active.current)} r="5" fill="var(--muted)" stroke="var(--surface)" strokeWidth="2" />
            {showOptimized && <circle cx={xs[hover]} cy={y(active.optimized)} r="6" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />}
          </>
        )}
        <text x="0" y={H + 19} fontSize="12" fill="var(--muted)">{shortDate(curve[0].date)}</text>
        <text x={W} y={H + 19} fontSize="12" fill="var(--muted)" textAnchor="end">{shortDate(curve[curve.length - 1].date)}</text>
      </svg>
      {active && (
        <div className="tip" style={{ left: `${Math.min(82, Math.max(18, (xs[hover] / W) * 100))}%` }}>
          <b>{fullDate(active.date)}</b>
          <span className="num muted">Today&apos;s plan {inr(active.current)}</span>
          {showOptimized && <span className="num" style={{ color: "var(--accent)" }}>Faster plan {inr(active.optimized)}</span>}
        </div>
      )}
    </div>
  );
}

// Principal vs interest paid each year. Years already paid are solid, future years lighter.
export function YearBars({ years }) {
  if (years.length === 0) return null;
  const W = 600;
  const H = 170;
  const top = Math.max(1, ...years.map((y) => y.principal + y.interest));
  const slot = W / years.length;
  const barW = Math.min(52, slot * 0.6);
  const h = (v) => (v / top) * (H - 12);

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H + 26}`} role="img" aria-label="Principal and interest paid each year">
      <line x1="0" y1={H} x2={W} y2={H} stroke="var(--border)" />
      {years.map((y, i) => {
        const cx = slot * i + slot / 2;
        const ph = h(y.principal);
        const ih = h(y.interest);
        return (
          <g key={y.year} opacity={y.past ? 1 : 0.55} style={{ "--i": Math.min(i, 24) }}>
            <title>{`${y.year}: principal ${inr(y.principal)}, interest ${inr(y.interest)}`}</title>
            <rect className="grow" x={cx - barW / 2} y={H - ph} width={barW} height={Math.max(1, ph)} rx="4" fill="var(--c3)" />
            <rect className="grow" x={cx - barW / 2} y={H - ph - ih} width={barW} height={Math.max(1, ih)} rx="4" fill="var(--c4)" />
            <text x={cx} y={H + 19} fontSize="12" textAnchor="middle" fill="var(--muted)">{years.length > 9 ? String(y.year).slice(2) : y.year}</text>
          </g>
        );
      })}
    </svg>
  );
}
