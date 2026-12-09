import { useState } from "react";
import { inr } from "./api";

// Total owed over the months: avalanche (accent) against snowball (amber, dashed).
// Each is an array of balances, one per month, starting with month 0.
function PayoffChart({ avalanche, snowball }) {
  const [hover, setHover] = useState(null);
  const length = Math.max(avalanche.length, snowball.length);
  if (length < 2) return null;

  const W = 600;
  const H = 190;
  const top = Math.max(1, avalanche[0] || 0, snowball[0] || 0);
  const x = (i) => (i / (length - 1)) * W;
  const y = (v) => H - 6 - (v / top) * (H - 18);
  const at = (arr, i) => (i < arr.length ? arr[i] : 0);
  const path = (arr) =>
    Array.from({ length }, (_, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(at(arr, i)).toFixed(1)}`).join(" ");

  const move = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    setHover(Math.max(0, Math.min(length - 1, Math.round((px / W) * (length - 1)))));
  };

  return (
    <div className="trend">
      <svg className="chart" viewBox={`0 0 ${W} ${H + 24}`} role="img" aria-label="Total credit card balance over time, avalanche against snowball"
           onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
        <line x1="0" y1={H} x2={W} y2={H} stroke="var(--border)" />
        <path d={path(snowball)} fill="none" stroke="var(--c4)" strokeWidth="2.5" strokeDasharray="6 5" strokeLinecap="round" strokeLinejoin="round" />
        <path className="draw" pathLength="1" d={path(avalanche)} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="var(--muted)" strokeDasharray="3 3" opacity="0.6" />
            <circle cx={x(hover)} cy={y(at(avalanche, hover))} r="5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />
            <circle cx={x(hover)} cy={y(at(snowball, hover))} r="5" fill="var(--c4)" stroke="var(--surface)" strokeWidth="2" />
          </>
        )}
        <text x="0" y={H + 19} fontSize="12" fill="var(--muted)">Now</text>
        <text x={W} y={H + 19} fontSize="12" fill="var(--muted)" textAnchor="end">{length - 1} months</text>
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `${Math.min(82, Math.max(18, (x(hover) / W) * 100))}%` }}>
          <b>{hover === 0 ? "Today" : `After ${hover} month${hover === 1 ? "" : "s"}`}</b>
          <span className="num" style={{ color: "var(--accent)" }}>Avalanche {inr(at(avalanche, hover))}</span>
          <span className="num" style={{ color: "var(--c4)" }}>Snowball {inr(at(snowball, hover))}</span>
        </div>
      )}
    </div>
  );
}

export default PayoffChart;
