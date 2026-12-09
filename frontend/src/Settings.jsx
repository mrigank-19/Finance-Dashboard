import { useState, useEffect, useCallback, useRef } from "react";
import { API_BASE, inr, fullDate } from "./api";
import Modal from "./Modal";
import { hapticsEnabled, setHapticsEnabled, haptic } from "./motion.js";

import Loading from "./Loading.jsx";
const send = (url, method, body) =>
  fetch(`${API_BASE}${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }).then((res) => res.json());

function CategoryRow({ c, open, onToggle, onChange, onRename, onRemove }) {
  const [rule, setRule] = useState("");

  const addRule = () => {
    if (!rule.trim()) return;
    send("/settings/rules", "POST", { category_id: c.category_id, text: rule }).then((json) => {
      if (json.status === "success") setRule("");
      onChange(json);
    });
  };

  return (
    <div className={`cat ${open ? "open" : ""}`}>
      <button className="cat-head" onClick={onToggle} aria-expanded={open}>
        <span className="cat-name">
          {c.name}
          {c.locked && <span className="badge" title="Every total in the app leaves Transfer out">locked</span>}
        </span>
        <span className="cat-meta small muted">
          {c.transactions} transaction{c.transactions === 1 ? "" : "s"}
          {c.spent > 0 && ` · ${inr(c.spent)} spent`}
          {c.rules.length > 0 && ` · ${c.rules.length} rule${c.rules.length === 1 ? "" : "s"}`}
        </span>
        <svg className="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <div className="cat-collapse">
        <div className="cat-body">
          <div className="small muted" style={{ marginBottom: 8 }}>
            Rules: when a bank description contains this text, the transaction goes here.
          </div>
          <div className="rules">
            {c.rules.length === 0 && <span className="small muted">No rules yet.</span>}
            {c.rules.map((r) => (
              <span className="rule" key={r.rule_id}>
                {r.text}
                <button aria-label={`Remove rule ${r.text}`} onClick={() => send(`/settings/rules/${r.rule_id}`, "DELETE").then(onChange)}>×</button>
              </span>
            ))}
          </div>
          <div className="rule-add">
            <input className="input" placeholder="e.g. Swiggy" maxLength={30} value={rule} aria-label={`New rule for ${c.name}`}
                   onChange={(e) => setRule(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addRule()} />
            <button className="btn" onClick={addRule} disabled={rule.trim().length < 3}>Add rule</button>
          </div>
          {!c.locked && (
            <div className="btn-row" style={{ marginTop: 12 }}>
              <button className="btn btn-ghost" onClick={onRename}>Rename</button>
              <button className="btn btn-ghost btn-danger" onClick={onRemove}>Remove</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Settings() {
  const [data, setData] = useState(null);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(null);
  const [tab, setTab] = useState("categories");
  const [showUnused, setShowUnused] = useState(false);
  const [buzz, setBuzz] = useState(hapticsEnabled());
  const [name, setName] = useState("");
  const [toast, setToast] = useState(null);
  const [dialog, setDialog] = useState(null);
  const timer = useRef(null);

  const load = useCallback(() => {
    fetch(`${API_BASE}/settings/categories`)
      .then((res) => {
        if (!res.ok) throw new Error("bad response");
        return res.json();
      })
      .then((json) => {
        setData(json);
        setError(false);
      })
      .catch(() => setError(true));
    fetch(`${API_BASE}/settings/data`).then((res) => res.json()).then(setInfo).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    return () => clearTimeout(timer.current);
  }, [load]);

  const say = (json) => {
    clearTimeout(timer.current);
    setToast({ ok: json.status === "success", text: json.message || "Something went wrong.", id: Date.now() });
    timer.current = setTimeout(() => setToast(null), 4500);
    if (json.status === "success") load();
  };

  if (error) {
    return (
      <div className="card empty">
        <h3>Can&apos;t reach the backend</h3>
        <p>Make sure the FastAPI server is running on port 8000, then refresh.</p>
      </div>
    );
  }
  if (!data) return <Loading label="Opening your settings" />;

  const add = () => {
    if (!name.trim()) return;
    send("/settings/categories", "POST", { name }).then((json) => {
      if (json.status === "success") {
        setName("");
        setOpen(json.category_id);
      }
      say(json);
    });
  };

  const unc = data.uncategorised;
  const isUsed = (c) => c.transactions > 0 || c.rules.length > 0;
  const unusedCount = data.categories.filter((c) => !isUsed(c) && open !== c.category_id).length;

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Settings</h1>
      </div>

      {toast && <div key={toast.id} className={`toast ${toast.ok ? "" : "error"}`} role="status">{toast.text}</div>}

      <div className="seg" role="tablist" style={{ alignSelf: "flex-start" }}>
        {[["categories", "Categories"], ["data", "Data and backup"], ["about", "About"]].map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {tab === "categories" && (
        <div className="card">
          <p className="small muted" style={{ marginBottom: 16 }}>
            Rules sort new transactions into a category the moment you import them.
          </p>

          {unc.transactions > 0 && (
            <div className="notice warn unc">
              <span>
                <b>{unc.transactions}</b> transaction{unc.transactions === 1 ? " has" : "s have"} no category{unc.spent > 0 ? ` (${inr(unc.spent)} spent)` : ""}.
              </span>
              <button className="btn" onClick={() => send("/settings/recategorise", "POST").then(say)}>Sort them with my rules</button>
            </div>
          )}

          <div className="cat-add">
            <input className="input" placeholder="New category, e.g. Pets" maxLength={40} value={name} aria-label="New category name"
                   onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
            <button className="btn btn-primary" onClick={add} disabled={!name.trim()}>Add category</button>
          </div>

          <div className="cat-list">
            {data.categories.filter((c) => isUsed(c) || showUnused || open === c.category_id).map((c) => (
              <CategoryRow key={c.category_id} c={c} open={open === c.category_id}
                           onToggle={() => setOpen(open === c.category_id ? null : c.category_id)}
                           onChange={say}
                           onRename={() => setDialog({ type: "rename", c, name: c.name })}
                           onRemove={() => setDialog({ type: "remove", c, move: "" })} />
            ))}
          </div>
          {unusedCount > 0 && (
            <button type="button" className="link-btn" onClick={() => setShowUnused((v) => !v)}>
              {showUnused ? "Hide unused categories" : `Show ${unusedCount} unused ${unusedCount === 1 ? "category" : "categories"}`}
            </button>
          )}
        </div>
      )}

      {tab === "data" && (
        <div className="card">
          {info && (
            <p className="data-line">
              <b className="num">{info.transactions}</b> transactions, <b className="num">{info.accounts}</b> accounts, <b className="num">{info.holdings}</b> holdings
              {info.first_date && <span className="muted"> · {fullDate(info.first_date)} to {fullDate(info.last_date)}</span>}
            </p>
          )}
          <h3 className="sub-h">Back up everything</h3>
          <p className="small muted" style={{ margin: "4px 0 14px", maxWidth: 520 }}>
            A zip of CSV files that opens in Excel. Worth doing before you change anything big. Bank statements aren&apos;t inside it, but importing one again is always safe.
          </p>
          <a className="btn btn-primary" href={`${API_BASE}/settings/backup`} download>Download backup (.zip)</a>
        </div>
      )}

      {tab === "about" && (
        <div className="card">
          <label className="check-row">
            <input type="checkbox" checked={buzz} onChange={(e) => { setBuzz(e.target.checked); setHapticsEnabled(e.target.checked); if (e.target.checked) haptic("success"); }} />
            <span>
              <b>Light vibration on taps</b>
              <small className="muted">On phones that support it. Off automatically if your device asks for reduced motion.</small>
            </span>
          </label>
        </div>
      )}

      {tab === "about" && (
        <div className="card about">
          <p>
            This is a personal finance dashboard built as an academic project. It is made for one person, on their own computer:
            the data sits in a local MySQL database and nothing is sent to anyone.
          </p>
          <p>
            There is no login, so don&apos;t put it on the open internet as it is. Figures come from the statements and files you
            import, and the planning tools (loans, FIRE, goals, SIPs) use simple rules of thumb. They are guides, not financial advice.
          </p>
          <p className="small muted">Built with React, FastAPI and MySQL. The Account Aggregator sandbox is only a demo with fake data.</p>
        </div>
      )}

      {dialog && dialog.type === "rename" && (
        <Modal onClose={() => setDialog(null)}>
          <h2>Rename category</h2>
          <label className="field" style={{ marginTop: 14 }}>
            <span>Name</span>
            <input className="input" autoFocus maxLength={40} value={dialog.name} onChange={(e) => setDialog({ ...dialog, name: e.target.value })}
                   onKeyDown={(e) => e.key === "Enter" && document.getElementById("rename-save").click()} />
          </label>
          <div className="btn-row">
            <button className="btn" onClick={() => setDialog(null)}>Cancel</button>
            <button id="rename-save" className="btn btn-primary" disabled={!dialog.name.trim()}
                    onClick={() => send(`/settings/categories/${dialog.c.category_id}`, "PUT", { name: dialog.name }).then((json) => {
                      if (json.status === "success") setDialog(null);
                      say(json);
                    })}>Save</button>
          </div>
        </Modal>
      )}

      {dialog && dialog.type === "remove" && (
        <Modal onClose={() => setDialog(null)}>
          <h2>Remove {dialog.c.name}?</h2>
          <p className="small muted" style={{ margin: "6px 0 14px" }}>
            {dialog.c.transactions > 0
              ? `${dialog.c.transactions} transaction${dialog.c.transactions === 1 ? "" : "s"} use it. Choose where they go.`
              : "No transactions use it."}
            {dialog.c.has_budget && " Its budget is removed too."}
          </p>
          <label className="field">
            <span>Move its transactions and rules to</span>
            <select className="input" value={dialog.move} onChange={(e) => setDialog({ ...dialog, move: e.target.value })}>
              <option value="">Leave them uncategorised</option>
              {data.categories.filter((o) => o.category_id !== dialog.c.category_id).map((o) => (
                <option key={o.category_id} value={o.category_id}>{o.name}</option>
              ))}
            </select>
          </label>
          <div className="btn-row">
            <button className="btn" onClick={() => setDialog(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={() => send(`/settings/categories/${dialog.c.category_id}${dialog.move ? `?move_to=${dialog.move}` : ""}`, "DELETE").then((json) => {
              setDialog(null);
              setOpen(null);
              say(json);
            })}>Remove category</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default Settings;
