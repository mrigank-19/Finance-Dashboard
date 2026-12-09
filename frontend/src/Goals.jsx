import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { API_BASE, inr, monthYear, monthsLabel } from "./api";
import GoalForm from "./GoalForm";
import IdleCash from "./IdleCash";
import Fire from "./Fire.jsx";
import ProgressBar from "./ProgressBar";
import Modal from "./Modal";
import { celebrate } from "./motion";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
const STATUS = {
  done: { label: "Reached", cls: "good", bar: "ok" },
  ahead: { label: "Ahead", cls: "good", bar: "ok" },
  on_track: { label: "On track", cls: "info", bar: "ok" },
  behind: { label: "Behind", cls: "warn", bar: "warn" },
  overdue: { label: "Past due", cls: "bad", bar: "over" },
};

function AddMoney({ goal, onClose, onDone }) {
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const send = (sign) => {
    fetch(`${API_BASE}/goals/${goal.goal_id}/add`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: sign * Number(amount) }),
    })
      .then((r) => r.json())
      .then((json) => {
        if (json.status !== "success") return setError(json.message);
        if (sign > 0 && goal.saved < goal.target_amount && goal.saved + Number(amount) >= goal.target_amount) celebrate();
        return onDone();
      })
      .catch(() => setError("Could not reach the backend."));
  };
  const ok = Number(amount) > 0;
  return (
    <Modal onClose={onClose}>
      <h2>{goal.name}</h2>
      <p className="small muted" style={{ marginBottom: 14 }}>
        You have {inr(goal.saved)} of {inr(goal.target_amount)}. Add what you set aside, or take some out.
      </p>
      <label className="field">
        <span>Amount (₹)</span>
        <input className="input" type="number" min="0" step="any" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      {error && <p className="neg" style={{ marginTop: 10, fontWeight: 600 }}>{error}</p>}
      <div className="btn-row">
        <button className="btn" onClick={() => send(-1)} disabled={!ok}>Take out</button>
        <button className="btn btn-primary" onClick={() => send(1)} disabled={!ok}>Add</button>
      </div>
    </Modal>
  );
}

function GoalCard({ g, onEdit, onAdd }) {
  const s = STATUS[g.status];
  return (
    <div className="goal-card">
      <div className="loan-top">
        <div className="main">
          <div className="title">{g.name}</div>
          <div className="sub">
            {g.linked ? `Follows ${g.account_name}` : g.account_missing ? "Linked account was removed" : "Tracked by hand"}
            {" · "}by {monthYear(g.target_date)}
          </div>
        </div>
        <span className={`pill ${s.cls}`}>{s.label}</span>
      </div>
      <div className="goal-amounts">
        <span className="medium num">{inr(g.saved)}</span>
        <span className="muted small">of {inr(g.target_amount)}</span>
      </div>
      <ProgressBar pct={g.progress_pct} status={s.bar} />
      <div className="goal-need">
        {g.status === "done" ? (
          <span className="pos" style={{ fontWeight: 650 }}>Goal reached. Nice.</span>
        ) : g.required_monthly === null ? (
          <span className="neg" style={{ fontWeight: 650 }}>{inr(g.remaining)} still to go and the date has passed</span>
        ) : g.required_monthly === 0 ? (
          <span style={{ fontWeight: 650 }}>No more saving needed. Growth gets you there.</span>
        ) : (
          <span>Save <b className="num">{inr(g.required_monthly)}</b> a month for {monthsLabel(g.months_left)}</span>
        )}
      </div>
      {g.status !== "done" && g.projected_date && g.pace_monthly > 0 && (
        <p className="small muted">At your pace so far ({inr(g.pace_monthly)} a month): {monthYear(g.projected_date)}</p>
      )}
      {g.status !== "done" && g.pace_monthly !== null && g.pace_monthly <= 0 && (
        <p className="small muted">Nothing added since you started, so there is no pace to project yet.</p>
      )}
      <div className="btn-row" style={{ marginTop: 4 }}>
        <button className="btn btn-ghost" onClick={onEdit}>Edit</button>
        {!g.linked && <button className="btn" onClick={onAdd}>+ Add money</button>}
      </div>
    </div>
  );
}

function GoalList() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [form, setForm] = useState(null);
  const [adding, setAdding] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    fetch(`${API_BASE}/goals`)
      .then((r) => {
        if (!r.ok) throw new Error("bad response");
        return r.json();
      })
      .then((json) => {
        setData(json);
        setError(false);
      })
      .catch(() => setError(true));
  }, [reloadKey]);

  if (error) {
    return (
      <div className="card empty">
        <h3>Can&apos;t reach the backend</h3>
        <p>Make sure the FastAPI server is running on port 8000, then refresh.</p>
      </div>
    );
  }
  if (!data) return <Loading label="Checking your goals" />;
  if (!data.ready) {
    return (
      <div className="card empty">
        <h3>One setup step left</h3>
        <p>Run <b>backend/db/migration_stage8.sql</b> in MySQL Workbench, then refresh this page.</p>
      </div>
    );
  }

  const { goals, plan } = data;
  const open = goals.filter((g) => g.status !== "done");
  const done = goals.filter((g) => g.status === "done");
  const reload = () => setReloadKey((k) => k + 1);
  const finish = () => {
    setForm(null);
    setAdding(null);
    reload();
  };

  return (
    <div className="stack">
      <div className="page-actions">
        <button className="btn btn-primary" onClick={() => setForm({})}>+ New goal</button>
      </div>

      {plan.active > 0 && (
        <div className="card">
          <div className="card-title">Your plan</div>
          <div className="big num"><CountUp value={plan.required_total} /> <span className="muted small" style={{ fontWeight: 500, letterSpacing: 0 }}>a month</span></div>
          <p className="small muted" style={{ marginTop: 6 }}>
            needed across {plan.active} goal{plan.active === 1 ? "" : "s"}.{" "}
            {plan.surplus === null
              ? "Import a few months of statements to compare this with what you can spare."
              : plan.fits
                ? <>You have about <b className="num">{inr(Math.max(0, plan.surplus))}</b> spare each month, so this fits.</>
                : <>You have about <b className="num">{inr(Math.max(0, plan.surplus))}</b> spare each month, <b className="neg num">{inr(plan.gap)}</b> short. Push a date back or lower a target.</>}
          </p>
        </div>
      )}

      {goals.length === 0 && (
        <div className="card empty">
          <h3>No goals yet</h3>
          <p style={{ maxWidth: 460, margin: "0 auto 16px" }}>
            Pick something to save for, give it an amount and a date, and see exactly what to put aside each month.
          </p>
          <button className="btn btn-primary" onClick={() => setForm({})}>Set your first goal</button>
        </div>
      )}

      {open.length > 0 && (
        <div className="loan-list">
          {open.map((g) => <GoalCard key={g.goal_id} g={g} onEdit={() => setForm(g)} onAdd={() => setAdding(g)} />)}
        </div>
      )}
      {done.length > 0 && (
        <>
          <h2 className="small muted" style={{ textTransform: "uppercase", letterSpacing: 0.5 }}>Reached</h2>
          <div className="loan-list">
            {done.map((g) => <GoalCard key={g.goal_id} g={g} onEdit={() => setForm(g)} onAdd={() => setAdding(g)} />)}
          </div>
        </>
      )}

      {form && <GoalForm initial={form} onClose={() => setForm(null)} onSaved={finish} onDeleted={finish} />}
      {adding && <AddMoney goal={adding} onClose={() => setAdding(null)} onDone={finish} />}
    </div>
  );
}

function Goals() {
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const tab = requested === "idle" || requested === "fire" ? requested : "goals";
  const pick = (t) => setParams(t === "goals" ? {} : { tab: t }, { replace: true });
  return (
    <div className="stack">
      <div className="page-head">
        <h1>Goals</h1>
      </div>
      <div className="seg" style={{ alignSelf: "flex-start" }}>
        <button className={tab === "goals" ? "on" : ""} onClick={() => pick("goals")}>Savings goals</button>
        <button className={tab === "idle" ? "on" : ""} onClick={() => pick("idle")}>Idle cash</button>
        <button className={tab === "fire" ? "on" : ""} onClick={() => pick("fire")}>FIRE and what-if</button>
      </div>
      {tab === "idle" ? <IdleCash /> : tab === "fire" ? <Fire /> : <GoalList />}
    </div>
  );
}

export default Goals;
