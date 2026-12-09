import { bandColor } from "./health.js";
import CountUp from "./CountUp.jsx";

// Circular 0-100 gauge. Colour follows the band: strong / good / fair / needs work.
function ScoreRing({ score, size = 132, label }) {
  const r = 52;
  const circ = 2 * Math.PI * r;
  const filled = (Math.max(0, Math.min(100, score)) / 100) * circ;
  return (
    <svg className="score-ring" width={size} height={size} viewBox="0 0 132 132" role="img" aria-label={`Health score ${score} out of 100`}>
      <circle cx="66" cy="66" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="12" />
      <circle className="ring-fill" cx="66" cy="66" r={r} fill="none" stroke={bandColor(score)} strokeWidth="12" strokeLinecap="round"
              strokeDasharray={`${filled} ${circ - filled}`} transform="rotate(-90 66 66)" style={{ transition: "stroke-dasharray .5s ease" }} />
      <text x="66" y={label ? 68 : 75} textAnchor="middle" fontSize="38" fontWeight="750" fill="var(--text)"><CountUp value={score} format={(n) => String(Math.round(n))} /></text>
      {label && <text x="66" y="90" textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--muted)">{label}</text>}
    </svg>
  );
}

export default ScoreRing;
