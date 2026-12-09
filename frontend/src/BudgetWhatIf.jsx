import { useState, useEffect, useCallback, useRef } from "react";
import { API_BASE, inr } from "./api";
import CountUp from "./CountUp.jsx";
import Modal from "./Modal";

import Loading from "./Loading.jsx";
const call = (url, method, body) =>
  fetch(`${API_BASE}${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }).then((res) => res.json());

const signed = (n) => `${n >= 0 ? "+" : "−"}${inr(Math.abs(n))}`;

function sliderMax(c) {
  const top = Math.max(1000, c.baseline * 2, (c.budget || 0) * 1.2);
  return Math.ceil(top / 500) * 500;
}

function BudgetWhatIf({ tabs }) {
  const [sim, setSim] = useState(null);
  const [error, setError] = useState(false);
  const [amounts, setAmounts] = useState({});
  const [name, setName] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [toast, setToast] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const timer = useRef(null);

  const load = useCallback(() => {
    fetch(`${API_BASE}/budget-simulator`)
      .then((res) => {
        if (!res.ok) throw new Error("bad response");
        return res.json();
      })
      .then((json) => {
        setSim(json);
        setError(false);
      })
      .catch(() => setError(true));
  }, []);

  useEffect(() => {
    load();
    return () => clearTimeout(timer.current);
  }, [load]);

  const say = (json) => {
    clearTimeout(timer.current);
    setToast({ ok: json.status === "success", text: json.message || "Something went wrong.", id: Date.now() });
    timer.current = setTimeout(() => setToast(null), 4500);
  };

  if (error) {
    return (
      <div className="card empty">
        <h3>Couldn&apos;t load the simulator</h3>
        <p>Make sure the backend is running, then refresh.</p>
      </div>
    );
  }
  if (!sim) return <Loading label="Working out your typical month" />;

  const { categories, income } = sim;
  const changed = Object.keys(amounts).length;
  const spend = sim.uncategorised + categories.reduce((s, c) => s + (amounts[c.category_id] ?? c.baseline), 0);
  const saving = income === null ? null : income - spend;
  const delta = saving === null ? null : saving - sim.baseline_saving;
  const rate = saving !== null && income > 0 ? (saving / income) * 100 : null;
  const baseRate = sim.baseline_saving !== null && income > 0 ? (sim.baseline_saving / income) * 100 : null;
  const shown = showAll ? categories : categories.slice(0, 8);

  const setAmount = (c, raw) => {
    const value = Math.max(0, Number(raw) || 0);
    setAmounts((prev) => {
      const next = { ...prev };
      if (Math.abs(value - c.baseline) < 50) delete next[c.category_id];
      else next[c.category_id] = value;
      return next;
    });
  };

  const save = () =>
    call("/budget-scenarios", "POST", { name, amounts }).then((json) => {
      say(json);
      if (json.status === "success") {
        setName("");
        load();
      }
    });

  const tryIt = (sc) => {
    const next = {};
    Object.entries(sc.amounts).forEach(([cid, v]) => { next[Number(cid)] = v; });
    setAmounts(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const apply = (sc) =>
    call(`/budget-scenarios/${sc.scenario_id}/apply?month=${sim.month}`, "POST").then((json) => {
      setConfirm(null);
      say(json);
    });

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Budgets</h1>
      </div>
      {tabs}
      {toast && <div key={toast.id} className={`toast ${toast.ok ? "" : "error"}`} role="status">{toast.text}</div>}

      {categories.length === 0 ? (
        <div className="card empty">
          <h3>Nothing to simulate yet</h3>
          <p>Import a few months of transactions and your spending shows up here as sliders.</p>
        </div>
      ) : (
        <>
          <div className="card sim-hero">
            <div className="card-title">
              <span>If you stuck to these limits</span>
              {changed > 0 && <button className="btn btn-ghost" onClick={() => setAmounts({})}>Reset</button>}
            </div>
            {saving === null ? (
              <p>We need some income in your transactions (or a typed monthly income) to project savings.</p>
            ) : (
              <>
                <div className={`big num ${saving < 0 ? "neg" : ""}`} data-testid="sim-saving">
                  <CountUp value={saving} />
                </div>
                <p className="small muted" style={{ margin: "4px 0 10px" }}>
                  saved a month{rate !== null ? ` · ${rate.toFixed(0)}% of income` : ""}. A typical month saves {inr(sim.baseline_saving)}
                  {baseRate !== null ? ` (${baseRate.toFixed(0)}%)` : ""}.
                </p>
                <div className="sim-delta">
                  {changed === 0 ? (
                    <span className="pill info">Move a slider to try a change</span>
                  ) : (
                    <>
                      <span className={`pill ${delta >= 0 ? "good" : "bad"}`} data-testid="sim-delta">{signed(delta)} a month</span>
                      <span className={`pill ${delta >= 0 ? "good" : "bad"}`}>{signed(delta * 12)} a year</span>
                    </>
                  )}
                </div>
              </>
            )}
            {changed > 0 && (
              <div className="sim-save">
                <input className="input" placeholder="Name this scenario" maxLength={40} value={name} aria-label="Scenario name"
                       onChange={(e) => setName(e.target.value)} />
                <button className="btn btn-primary" onClick={save} disabled={!name.trim() || sim.scenarios.length >= sim.max_scenarios || !sim.ready}>
                  Save scenario
                </button>
              </div>
            )}
            {changed > 0 && !sim.ready && <p className="small neg" style={{ marginTop: 8 }}>Run backend/db/migration_stage12.sql in MySQL to save scenarios.</p>}
            {changed > 0 && sim.ready && sim.scenarios.length >= sim.max_scenarios && (
              <p className="small muted" style={{ marginTop: 8 }}>You have {sim.max_scenarios} scenarios saved. Remove one to save another.</p>
            )}
          </div>

          <div className="card">
            <div className="card-title">
              <span>Monthly limit by category</span>
              <span className="small muted" style={{ textTransform: "none", letterSpacing: 0 }}>
                typical = average of {sim.months_used.length === 1 && sim.partial_baseline ? "this month so far" : `your last ${sim.months_used.length} month${sim.months_used.length === 1 ? "" : "s"}`}
              </span>
            </div>
            <div className="sim-list">
              {shown.map((c) => {
                const value = amounts[c.category_id] ?? c.baseline;
                const diff = value - c.baseline;
                const pct = c.baseline > 0 ? Math.round((diff / c.baseline) * 100) : 0;
                const max = sliderMax(c);
                return (
                  <div className={`sim-row ${amounts[c.category_id] !== undefined ? "moved" : ""}`} key={c.category_id}>
                    <div className="sim-name">
                      <b>{c.name}</b>
                      <span className="small muted">typical {inr(c.baseline)}{c.budget !== null ? ` · budget ${inr(c.budget)}` : ""}</span>
                    </div>
                    <input className="slider" type="range" min="0" max={max} step={max > 20000 ? 500 : 100} value={Math.min(max, Math.round(value))}
                           aria-label={`${c.name} monthly limit`} onChange={(e) => setAmount(c, e.target.value)} />
                    <input className="input sim-num" type="number" min="0" step="100" value={Math.round(value)} aria-label={`${c.name} amount`}
                           onChange={(e) => setAmount(c, e.target.value)} />
                    <span className={`chip sim-chip ${diff < -49 ? "down" : diff > 49 ? "up" : ""}`}>
                      {Math.abs(diff) < 50 ? "no change" : `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`}
                    </span>
                  </div>
                );
              })}
            </div>
            {categories.length > 8 && (
              <button className="link-btn" style={{ marginTop: 10 }} onClick={() => setShowAll(!showAll)}>
                {showAll ? "Show fewer" : `Show all ${categories.length} categories`}
              </button>
            )}
            {sim.uncategorised > 0 && (
              <p className="small muted" style={{ marginTop: 12 }}>
                {inr(sim.uncategorised)} a month is uncategorised, so it stays as it is. Sort it in Settings to plan it too.
              </p>
            )}
          </div>

          {sim.scenarios.length > 0 && (
            <div className="card">
              <div className="card-title">Saved scenarios</div>
              <div className="sc-grid">
                <div className="sc-card base">
                  <b>Typical month</b>
                  <div className="sc-save num">{sim.baseline_saving === null ? "—" : inr(sim.baseline_saving)}</div>
                  <span className="small muted">saved a month{baseRate !== null ? ` · ${baseRate.toFixed(0)}%` : ""}</span>
                </div>
                {sim.scenarios.map((sc) => (
                  <div className="sc-card" key={sc.scenario_id}>
                    <div className="sc-top">
                      <b>{sc.name}</b>
                      <button className="btn btn-ghost" aria-label={`Remove ${sc.name}`} onClick={() => call(`/budget-scenarios/${sc.scenario_id}`, "DELETE").then((j) => { say(j); load(); })}>×</button>
                    </div>
                    <div className="sc-save num">{sc.saving === null ? "—" : inr(sc.saving)}</div>
                    <span className="small muted">saved a month{sc.saving_rate !== null ? ` · ${sc.saving_rate.toFixed(0)}%` : ""}</span>
                    {sc.delta_month !== null && (
                      <div className="sim-delta" style={{ margin: "8px 0" }}>
                        <span className={`pill ${sc.delta_month >= 0 ? "good" : "bad"}`}>{signed(sc.delta_month)} a month</span>
                        <span className="pill info">{signed(sc.delta_year)} a year</span>
                      </div>
                    )}
                    <ul className="sc-changes small">
                      {sc.changed.slice(0, 3).map((c) => (
                        <li key={c.category_id}>{c.name}: {inr(c.from)} → <b>{inr(c.to)}</b></li>
                      ))}
                      {sc.changed.length > 3 && <li className="muted">and {sc.changed.length - 3} more</li>}
                    </ul>
                    <div className="btn-row">
                      <button className="btn" onClick={() => tryIt(sc)}>Try it</button>
                      <button className="btn btn-primary" onClick={() => setConfirm(sc)}>Use as my budget</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {confirm && (
        <Modal onClose={() => setConfirm(null)}>
          <h2>Use “{confirm.name}” as your budget?</h2>
          <p className="small muted" style={{ margin: "6px 0 12px" }}>
            These limits become your real budgets from this month onward (rounded up to the next ₹10). Categories you didn&apos;t touch keep their budget.
          </p>
          <ul className="sc-changes">
            {confirm.changed.map((c) => <li key={c.category_id}>{c.name}: {inr(c.to)}{c.to === 0 ? " (can't budget ₹0, skipped)" : ""}</li>)}
          </ul>
          <div className="btn-row">
            <button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={() => apply(confirm)}>Apply</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default BudgetWhatIf;
