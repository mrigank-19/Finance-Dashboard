import { useState, useEffect } from "react";
import { API_BASE, inr, shiftMonth } from "./api";
import Modal from "./Modal";
import ProgressBar from "./ProgressBar";

// Budget vs spend for the last few months: bar = spent, line = budget
function HistoryChart({ history, current }) {
  const shown = history.filter((h) => h.budgeted > 0 || h.spent > 0);
  if (shown.filter((h) => h.budgeted > 0).length < 2) return null;
  const W = 600;
  const H = 150;
  const top = Math.max(1, ...history.map((h) => Math.max(h.budgeted, h.spent)));
  const slot = W / history.length;
  const barW = Math.min(46, slot * 0.5);
  const y = (v) => H - (v / top) * (H - 10);

  return (
    <div className="card">
      <div className="card-title">Last months</div>
      <svg className="chart" viewBox={`0 0 ${W} ${H + 26}`} role="img" aria-label="Budget versus spend for recent months">
        <line x1="0" y1={H} x2={W} y2={H} stroke="var(--border)" />
        {history.map((h, i) => {
          const cx = slot * i + slot / 2;
          const over = h.spent > h.budgeted;
          return (
            <g key={h.month} opacity={h.month === current ? 1 : 0.85}>
              <title>{`${h.label}: ${inr(h.spent)} spent of ${inr(h.budgeted)}`}</title>
              {h.budgeted > 0 && (
                <>
                  <rect x={cx - barW / 2} y={y(h.spent)} width={barW} height={Math.max(2, H - y(h.spent))} rx="6"
                        fill={over ? "var(--neg)" : "var(--pos)"} />
                  <line x1={cx - barW / 2 - 8} x2={cx + barW / 2 + 8} y1={y(h.budgeted)} y2={y(h.budgeted)}
                        stroke="var(--text)" strokeWidth="2" strokeDasharray="4 3" />
                </>
              )}
              <text x={cx} y={H + 19} fontSize="14" textAnchor="middle"
                    fill={h.month === current ? "var(--text)" : "var(--muted)"} fontWeight={h.month === current ? 700 : 400}>
                {h.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="legend small muted" style={{ marginTop: 8 }}>
        <span><i className="dot" style={{ background: "var(--pos)" }} />Within budget</span>
        <span><i className="dot" style={{ background: "var(--neg)" }} />Over budget</span>
        <span>- - Budget</span>
      </div>
    </div>
  );
}

function Budgets() {
  const [month, setMonth] = useState(null); // null = backend picks the latest month
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [dialog, setDialog] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/budgets${month ? `?month=${month}` : ""}`)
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
  }, [month, reloadKey]);

  const reload = () => setReloadKey((k) => k + 1);

  if (error) {
    return (
      <div className="card empty">
        <h3>Couldn&apos;t load budgets</h3>
        <p>Make sure the backend is running. If this is the first time, run <b>backend/db/migration_stage4.sql</b> in MySQL, then refresh.</p>
      </div>
    );
  }
  if (!data) return <p className="muted">Loading…</p>;

  const { summary, budgets, available } = data;
  const tick = data.partial ? (data.through_day / data.days_in_month) * 100 : null;
  const suggestions = available.filter((a) => a.suggested).slice(0, 5);

  // ---------- dialog ----------
  const openAdd = () => {
    const first = available.find((a) => a.suggested) || available[0];
    if (!first) return;
    setDialog({
      mode: "add",
      category_id: String(first.category_id),
      amount: first.suggested ? String(first.suggested) : "",
      rollover: false,
      error: "",
    });
  };

  const openEdit = (b) => {
    setDialog({
      mode: "edit",
      category_id: String(b.category_id),
      name: b.category,
      amount: String(b.base_limit),
      rollover: b.rollover,
      error: "",
    });
  };

  const chosen = dialog && dialog.mode === "add" ? available.find((a) => String(a.category_id) === dialog.category_id) : null;
  const editing = dialog && dialog.mode === "edit" ? budgets.find((b) => String(b.category_id) === dialog.category_id) : null;
  const hintAvg = chosen ? chosen.avg_spend : null;
  const hintSuggested = chosen ? chosen.suggested : null;

  const changeCategory = (e) => {
    const next = available.find((a) => String(a.category_id) === e.target.value);
    setDialog({ ...dialog, category_id: e.target.value, amount: next && next.suggested ? String(next.suggested) : "" });
  };

  const save = () => {
    fetch(`${API_BASE}/budgets/${dialog.category_id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: Number(dialog.amount), rollover: dialog.rollover, month: data.month }),
    })
      .then((res) => res.json())
      .then((json) => {
        if (json.status === "success") {
          setDialog(null);
          reload();
        } else {
          setDialog({ ...dialog, error: json.message || "Could not save." });
        }
      })
      .catch(() => setDialog({ ...dialog, error: "Could not reach the backend." }));
  };

  const remove = () => {
    fetch(`${API_BASE}/budgets/${dialog.category_id}?month=${data.month}`, { method: "DELETE" })
      .then((res) => res.json())
      .then(() => {
        setDialog(null);
        reload();
      });
  };

  const createSuggested = () => {
    Promise.all(
      suggestions.map((s) =>
        fetch(`${API_BASE}/budgets/${s.category_id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amount: s.suggested, rollover: false, month: data.month }),
        })
      )
    ).then(reload);
  };

  const dialogValid = dialog && Number(dialog.amount) > 0 && dialog.category_id !== "";

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Budgets</h1>
        <div className="btn-row">
          <div className="month-switch">
            <button disabled={!data.has_prev} onClick={() => setMonth(shiftMonth(data.month, -1))} aria-label="Previous month">‹</button>
            <strong>{data.month_label}</strong>
            <button disabled={!data.has_next} onClick={() => setMonth(shiftMonth(data.month, 1))} aria-label="Next month">›</button>
          </div>
          {available.length > 0 && budgets.length > 0 && (
            <button className="btn btn-primary" onClick={openAdd}>+ Add</button>
          )}
        </div>
      </div>

      {summary ? (
        <div className="card">
          <div className="card-title" style={{ marginBottom: 6 }}>
            <span>{summary.remaining >= 0 ? "Left to spend" : "Over budget by"}</span>
            <span>
              {summary.over_count > 0 && <span className="pill bad">{summary.over_count} over</span>}{" "}
              {summary.warn_count > 0 && <span className="pill warn">{summary.warn_count} close to limit</span>}
            </span>
          </div>
          <div className={`big num ${summary.remaining < 0 ? "neg" : ""}`}>{inr(Math.abs(summary.remaining))}</div>
          <p className="small muted" style={{ margin: "6px 0 14px" }}>
            {inr(summary.spent)} spent of {inr(summary.budgeted)}
            {data.partial && data.days_left > 0 && ` · ${data.days_left} days left`}
            {summary.daily_left ? ` · about ${inr(summary.daily_left)} a day` : ""}
          </p>
          <ProgressBar pct={summary.pct} status={summary.status} tick={tick} />
          {summary.unbudgeted_spent > 0 && (
            <p className="small muted" style={{ marginTop: 12 }}>
              {inr(summary.unbudgeted_spent)} was spent in categories without a budget.
            </p>
          )}
        </div>
      ) : (
        <div className="card empty">
          <h3>Plan your month</h3>
          {suggestions.length > 0 ? (
            <>
              <p style={{ marginBottom: 14 }}>Based on your last few months, here is a starting point.</p>
              <div className="sug-list">
                {suggestions.map((s) => (
                  <div className="sug" key={s.category_id}>
                    <span>{s.name}</span>
                    <b className="num">{inr(s.suggested)}</b>
                  </div>
                ))}
              </div>
              <div className="btn-row" style={{ justifyContent: "center", marginTop: 18 }}>
                <button className="btn btn-primary" onClick={createSuggested}>Create these budgets</button>
                <button className="btn" onClick={openAdd}>Set my own</button>
              </div>
            </>
          ) : (
            <>
              <p style={{ marginBottom: 14 }}>Set a monthly limit for a category and track it as you spend.</p>
              {available.length > 0 && <button className="btn btn-primary" onClick={openAdd}>Add a budget</button>}
            </>
          )}
        </div>
      )}

      {budgets.length > 0 && (
        <div className="card" style={{ padding: "6px 20px" }}>
          {budgets.map((b) => {
            const paceWarn = b.status === "warn" && b.projected !== null && b.projected > b.limit;
            return (
              <button className="bud" key={b.category_id} onClick={() => openEdit(b)}>
                <div className="bud-head">
                  <span className="bud-name">
                    {b.category}
                    {b.rollover && <span className="badge" title="Unspent money carries into next month">↻</span>}
                  </span>
                  <span className="num">
                    <b>{inr(b.spent)}</b> <span className="muted">/ {inr(b.limit)}</span>
                  </span>
                </div>
                <ProgressBar pct={b.pct} status={b.status} tick={tick} />
                <div className="bud-foot small">
                  {b.status === "over" ? (
                    <span className="neg">Over by {inr(-b.remaining)}</span>
                  ) : paceWarn ? (
                    <span className="amber">On pace for about {inr(b.projected)} this month</span>
                  ) : (
                    <span className="muted">
                      {inr(b.remaining)} left{b.daily_left ? ` · ${inr(b.daily_left)} a day` : ""}
                    </span>
                  )}
                  <span className="muted">
                    {b.carried > 0
                      ? `+${inr(b.carried)} carried over`
                      : b.last_month.limit !== null
                        ? `Last month ${inr(b.last_month.spent)} of ${inr(b.last_month.limit)}`
                        : ""}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <HistoryChart history={data.history} current={data.month} />

      {dialog && (
        <Modal onClose={() => setDialog(null)}>
          <h2>{dialog.mode === "add" ? "Add budget" : `${dialog.name} budget`}</h2>
          <p className="small muted" style={{ marginBottom: 16 }}>
            Monthly limit, starting {data.month_label} and carrying forward until you change it.
          </p>
          <div className="stack" style={{ gap: 12 }}>
            {dialog.mode === "add" && (
              <label className="field">
                <span>Category</span>
                <select className="input" value={dialog.category_id} onChange={changeCategory}>
                  {available.map((a) => (
                    <option key={a.category_id} value={a.category_id}>{a.name}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span>Monthly limit (₹)</span>
              <input
                className="input"
                type="number"
                min="1"
                step="100"
                autoFocus
                value={dialog.amount}
                onChange={(e) => setDialog({ ...dialog, amount: e.target.value })}
              />
            </label>
            {hintAvg > 0 && (
              <p className="small muted" style={{ marginTop: -4 }}>
                You spent about {inr(hintAvg)} a month here recently.
                {hintSuggested && String(hintSuggested) !== dialog.amount && (
                  <>
                    {" "}
                    <button className="link" onClick={() => setDialog({ ...dialog, amount: String(hintSuggested) })}>
                      Use {inr(hintSuggested)}
                    </button>
                  </>
                )}
              </p>
            )}
            {editing && editing.last_month.limit !== null && (
              <p className="small muted" style={{ marginTop: -4 }}>
                Last month: {inr(editing.last_month.spent)} spent of {inr(editing.last_month.limit)}.
              </p>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={dialog.rollover}
                onChange={(e) => setDialog({ ...dialog, rollover: e.target.checked })}
              />
              Carry unspent money into next month
            </label>
          </div>
          {dialog.error && <p className="neg" style={{ marginTop: 12, fontWeight: 600 }}>{dialog.error}</p>}
          <div className="btn-row" style={{ justifyContent: "space-between" }}>
            <span>{dialog.mode === "edit" && <button className="btn btn-ghost btn-danger" onClick={remove}>Remove</button>}</span>
            <span className="btn-row">
              <button className="btn" onClick={() => setDialog(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={save} disabled={!dialogValid}>Save</button>
            </span>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default Budgets;
