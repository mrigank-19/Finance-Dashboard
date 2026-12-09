// Ring chart. segments: [{ label, value, color }]; centre shows two short lines of text.
function Donut({ segments, size = 150, thickness = 18, top, bottom }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg className="donut" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Allocation">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={thickness} />
      {total > 0 &&
        segments.map((s) => {
          const len = (s.value / total) * c;
          const el = (
            <circle
              key={s.label}
              className="donut-seg"
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={thickness}
              strokeDasharray={`${Math.max(0, len - 2)} ${c - Math.max(0, len - 2)}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
          offset += len;
          return el;
        })}
      <text x="50%" y="47%" textAnchor="middle" fontSize="12" fill="var(--muted)" fontWeight="600">{top}</text>
      <text x="50%" y="62%" textAnchor="middle" fontSize="18" fill="var(--text)" fontWeight="700">{bottom}</text>
    </svg>
  );
}

export default Donut;
