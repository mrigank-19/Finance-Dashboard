import { inr } from "./api";

// compact rupee label for the axis: 12500000 -> 1.3Cr, 450000 -> 4.5L
function short(v) {
  const n = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (n >= 10000000) return `${sign}${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `${sign}${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `${sign}${Math.round(n / 1000)}k`;
  return `${sign}${Math.round(n)}`;
}

// Your pot year by year (in today's rupees) against the FIRE number.
// points: [{ year, corpus, scenario? }], target / scenarioTarget: rupees, months / scenarioMonths: months until FIRE or null.
function FireChart({ points, target, scenarioTarget, months, scenarioMonths }) {
  const W = 600;
  const H = 220;
  const maxYear = points[points.length - 1].year;
  const hasScenario = points.some((p) => p.scenario !== undefined);
  const values = points.flatMap((p) => [p.corpus, p.scenario].filter((v) => v !== undefined)).concat([target, scenarioTarget ?? target]);
  const top = Math.max(1, ...values) * 1.06;
  const bottom = Math.min(0, ...values);
  const x = (year) => (year / maxYear) * W;
  const y = (v) => H - ((v - bottom) / (top - bottom)) * (H - 16);
  const line = (key) => points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.year).toFixed(1)} ${y(p[key]).toFixed(1)}`).join(" ");
  const step = maxYear > 30 ? 10 : maxYear > 15 ? 5 : maxYear > 8 ? 2 : 1;
  const ticks = points.filter((p) => p.year % step === 0);
  const marker = (m, color, label) =>
    m !== null && m !== undefined && m <= maxYear * 12 ? (
      <g key={label}>
        <circle cx={x(m / 12)} cy={y(m === 0 ? points[0].corpus : target)} r="5" fill={color} stroke="var(--surface)" strokeWidth="2" />
      </g>
    ) : null;

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H + 28}`} role="img" aria-label="Your savings growing towards the FIRE number">
      <line x1="0" y1={H} x2={W} y2={H} stroke="var(--border)" />
      {bottom < 0 && <line x1="0" y1={y(0)} x2={W} y2={y(0)} stroke="var(--border)" strokeDasharray="2 4" />}
      <text x="0" y="11" fontSize="11" fill="var(--muted)">{short(top)}</text>

      <line x1="0" y1={y(target)} x2={W} y2={y(target)} stroke="var(--muted)" strokeDasharray="5 5" />
      <text x="0" y={y(target) - 6} fontSize="11" textAnchor="start" fill="var(--muted)">FIRE number {short(target)}</text>
      {hasScenario && scenarioTarget !== null && Math.abs(scenarioTarget - target) > 1 && (
        <line x1="0" y1={y(scenarioTarget)} x2={W} y2={y(scenarioTarget)} stroke="var(--c3)" strokeDasharray="5 5" opacity="0.6" />
      )}

      <path className="draw" pathLength="1" d={line("corpus")} fill="none" stroke="var(--c1)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {hasScenario && <path className="draw" pathLength="1" d={line("scenario")} fill="none" stroke="var(--c3)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
      {marker(months, "var(--c1)", "base")}
      {hasScenario && marker(scenarioMonths, "var(--c3)", "scenario")}

      {points.map((p) => (
        <circle key={p.year} cx={x(p.year)} cy={y(p.corpus)} r="7" fill="transparent">
          <title>{`${p.year === 0 ? "Today" : `After ${p.year} year${p.year === 1 ? "" : "s"}`}\nNow: ${inr(p.corpus)}${p.scenario !== undefined ? `\nWhat-if: ${inr(p.scenario)}` : ""}`}</title>
        </circle>
      ))}
      {ticks.map((p) => (
        <text key={p.year} x={x(p.year)} y={H + 18} fontSize="11" textAnchor={p.year === 0 ? "start" : p.year === maxYear ? "end" : "middle"} fill="var(--muted)">
          {p.year === 0 ? "Today" : `${p.year} yr`}
        </text>
      ))}
    </svg>
  );
}

export default FireChart;
