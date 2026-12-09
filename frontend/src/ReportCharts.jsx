import { inr, shortDate } from "./api";
import { SERIES_COLORS } from "./chartColors.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// compact rupee label for axes: 125000 -> 1.3L, 12500 -> 12.5k
function short(v) {
  const n = Math.abs(v);
  if (n >= 10000000) return `${(v / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `${(v / 100000).toFixed(1)}L`;
  if (n >= 1000) return `${(v / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(Math.round(v));
}

function Axis({ W, H, top }) {
  return (
    <>
      <line x1="0" y1={H} x2={W} y2={H} stroke="var(--border)" />
      <line x1="0" y1={H * 0.5} x2={W} y2={H * 0.5} stroke="var(--border)" strokeDasharray="2 4" />
      <text x="0" y="11" fontSize="11" fill="var(--muted)">{short(top)}</text>
    </>
  );
}

// Spending per day (or per month for long reports). points: [{ label, amount }]
export function SpendBars({ points, unit }) {
  if (points.length === 0) return null;
  const W = 600;
  const H = 170;
  const top = Math.max(1, ...points.map((p) => p.amount));
  const slot = W / points.length;
  const barW = Math.max(2, Math.min(40, slot * 0.7));
  const label = (p) => (unit === "day" ? shortDate(p.label) : `${MONTHS[Number(p.label.slice(5)) - 1]} ${p.label.slice(2, 4)}`);
  const every = Math.max(1, Math.ceil(points.length / 8));

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H + 26}`} role="img" aria-label={unit === "day" ? "Spending each day" : "Spending each month"}>
      <Axis W={W} H={H} top={top} />
      {points.map((p, i) => {
        const h = (p.amount / top) * (H - 18);
        const cx = slot * i + slot / 2;
        return (
          <g key={p.label} style={{ "--i": Math.min(i, 40) }}>
            <title>{`${label(p)}: ${inr(p.amount)}`}</title>
            <rect className="grow" x={cx - barW / 2} y={H - Math.max(h, p.amount > 0 ? 2 : 0)} width={barW} height={Math.max(h, p.amount > 0 ? 2 : 0)} rx="2" fill="var(--c1)" />
            {i % every === 0 && <text x={cx} y={H + 18} fontSize="11" textAnchor={i === 0 ? "start" : "middle"} fill="var(--muted)">{label(p)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

// Income against spending, a pair of bars per month. months: [{ label, income, spend, partial }]
export function IncomeSpendBars({ months }) {
  if (months.length === 0) return null;
  const W = 600;
  const H = 190;
  const top = Math.max(1, ...months.map((m) => Math.max(m.income, m.spend)));
  const slot = W / months.length;
  const barW = Math.min(30, slot * 0.34);
  const h = (v) => (v / top) * (H - 18);

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H + 26}`} role="img" aria-label="Income and spending each month">
      <Axis W={W} H={H} top={top} />
      {months.map((m, i) => {
        const cx = slot * i + slot / 2;
        return (
          <g key={m.month} opacity={m.partial ? 0.5 : 1} style={{ "--i": Math.min(i, 24) }}>
            <title>{`${m.label}${m.partial ? " (part of the month)" : ""}\nIncome ${inr(m.income)}\nSpent ${inr(m.spend)}\nSaved ${inr(m.saved)}`}</title>
            <rect className="grow" x={cx - barW - 1} y={H - h(m.income)} width={barW} height={Math.max(1, h(m.income))} rx="3" fill="var(--c3)" />
            <rect className="grow" x={cx + 1} y={H - h(m.spend)} width={barW} height={Math.max(1, h(m.spend))} rx="3" fill="var(--c1)" />
            <text x={cx} y={H + 18} fontSize="11" textAnchor="middle" fill="var(--muted)">{m.label.slice(0, 3)}</text>
          </g>
        );
      })}
    </svg>
  );
}

// Spending split by category, one stacked bar per month. series: [{ name, values: [per month] }]
export function StackedBars({ months, series }) {
  if (months.length === 0) return null;
  const W = 600;
  const H = 190;
  const totals = months.map((_, i) => series.reduce((sum, s) => sum + s.values[i], 0));
  const top = Math.max(1, ...totals);
  const slot = W / months.length;
  const barW = Math.min(46, slot * 0.6);
  const h = (v) => (v / top) * (H - 18);

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H + 26}`} role="img" aria-label="Spending by category each month">
      <Axis W={W} H={H} top={top} />
      {months.map((m, i) => {
        const cx = slot * i + slot / 2;
        let y = H;
        return (
          <g key={m.month} opacity={m.partial ? 0.5 : 1} style={{ "--i": Math.min(i, 24) }}>
            <title>{`${m.label}: ${inr(totals[i])}\n${series.filter((s) => s.values[i] > 0).map((s) => `${s.name} ${inr(s.values[i])}`).join("\n")}`}</title>
            {series.map((s, k) => {
              const height = h(s.values[i]);
              y -= height;
              return height > 0.5 ? <rect className="grow" key={s.name} x={cx - barW / 2} y={y} width={barW} height={height} fill={SERIES_COLORS[k % SERIES_COLORS.length]} /> : null;
            })}
            <text x={cx} y={H + 18} fontSize="11" textAnchor="middle" fill="var(--muted)">{m.label.slice(0, 3)}</text>
          </g>
        );
      })}
    </svg>
  );
}
