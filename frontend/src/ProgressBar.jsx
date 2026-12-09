// Colour-coded budget bar. status: ok (green) | warn (amber) | over (red).
// tick = where "today" sits in the month (0-100), so you can see if you are ahead of pace.
function ProgressBar({ pct, status, tick = null, small = false }) {
  return (
    <div className={`pbar ${small ? "small" : ""}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <i className={status} style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} />
      {tick !== null && <span className="tick" style={{ left: `${tick}%` }} />}
    </div>
  );
}

export default ProgressBar;
