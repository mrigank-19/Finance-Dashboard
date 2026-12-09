import { useState, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { API_BASE, inr, inrExact, fullDate, pctLabel } from "./api";
import Donut from "./Donut";
import TrendChart from "./TrendChart";
import Sips from "./Sips.jsx";

import Loading from "./Loading.jsx";
import CountUp from "./CountUp.jsx";
import Highlights from "./Highlights.jsx";
const TYPE_COLORS = { stocks: "var(--c1)", mf: "var(--c3)" };
const TABS = [
  { key: "all", label: "All" },
  { key: "stocks", label: "Stocks" },
  { key: "mf", label: "Mutual funds" },
];

const sign = (n) => (n >= 0 ? "+" : "−");

function Portfolio({ tabs }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState("all");
  const [sort, setSort] = useState({ key: "value", dir: "desc" });

  useEffect(() => {
    fetch(`${API_BASE}/investments`)
      .then((res) => {
        if (!res.ok) throw new Error("bad response");
        return res.json();
      })
      .then(setData)
      .catch(() => setError(true));
  }, []);

  const rows = useMemo(() => {
    if (!data) return [];
    const list = data.holdings.filter((h) => tab === "all" || h.type === tab);
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const av = sort.key === "name" ? a.name.toLowerCase() : (a[sort.key] ?? -Infinity);
      const bv = sort.key === "name" ? b.name.toLowerCase() : (b[sort.key] ?? -Infinity);
      return av < bv ? -dir : av > bv ? dir : 0;
    });
  }, [data, tab, sort]);

  if (error) {
    return (
      <div className="card empty">
        <h3>Can&apos;t reach the backend</h3>
        <p>Make sure the FastAPI server is running on port 8000, then refresh.</p>
      </div>
    );
  }
  if (!data) return <Loading label="Pricing your holdings" />;

  const { summary } = data;
  if (!summary) {
    return (
      <div className="stack">
        <div className="page-head"><h1>Investments</h1></div>
        <div className="card empty">
          <h3>No investments yet</h3>
          <p>
            <Link to="/import" style={{ color: "var(--accent)", fontWeight: 600 }}>Import your stock or mutual fund holdings</Link>{" "}
            to see your portfolio here.
          </p>
        </div>
      </div>
    );
  }

  const sortBy = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" }));
  const arrow = (key) => (sort.key === key ? (sort.dir === "asc" ? " ↑" : " ↓") : "");
  const segments = data.by_type.map((t) => ({ label: t.label, value: t.value, color: TYPE_COLORS[t.type] }));
  const gain = summary.pnl >= 0;
  const stalePrices = data.prices_age_days !== null && data.prices_age_days > 7;

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Investments</h1>
        {data.prices_as_of && <span className="small muted">Prices from your import on {fullDate(data.prices_as_of)}</span>}
      </div>
      {tabs}

      {stalePrices && (
        <div className="notice warn">
          These prices are {data.prices_age_days} days old.{" "}
          <Link to="/import" style={{ textDecoration: "underline" }}>Import your latest holdings</Link> to refresh them.
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-title">
            <span>Portfolio value</span>
            <span className={`pill ${gain ? "good" : "bad"}`}>
              {gain ? "▲" : "▼"} {summary.pnl_pct !== null ? pctLabel(Math.abs(summary.pnl_pct)) : ""}
            </span>
          </div>
          <div className="big num"><CountUp value={summary.value} /></div>
          <p className="small muted" style={{ marginTop: 6 }}>
            Invested {inr(summary.invested)} ·{" "}
            <span className={`num ${gain ? "pos" : "neg"}`}>
              {sign(summary.pnl)}{inr(Math.abs(summary.pnl))} {gain ? "profit" : "loss"}
            </span>
          </p>
          <div className="stats" style={{ gridTemplateColumns: `repeat(${data.by_type.length}, 1fr)` }}>
            {data.by_type.map((t) => (
              <div key={t.type}>
                <span>{t.label} · {t.count}</span>
                <b className="num">{inr(t.value)}</b>
                <small className={`num ${t.pnl >= 0 ? "pos" : "neg"}`} style={{ display: "block", fontWeight: 600 }}>
                  {sign(t.pnl)}{inr(Math.abs(t.pnl))}{t.pnl_pct !== null ? ` (${sign(t.pnl_pct)}${Math.abs(t.pnl_pct)}%)` : ""}
                </small>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-title">Allocation</div>
          <div className="alloc">
            <Donut segments={segments} top="Holdings" bottom={String(summary.count)} />
            <div className="alloc-legend">
              {data.by_type.map((t) => (
                <div className="alloc-row" key={t.type}>
                  <span><i className="dot" style={{ background: TYPE_COLORS[t.type] }} />{t.label}</span>
                  <b className="num">{t.pct}%</b>
                </div>
              ))}
              <p className="small muted" style={{ marginTop: 10 }}>
                Largest: {data.holdings[0].name} ({data.holdings[0].weight}%)
              </p>
            </div>
          </div>
        </div>
      </div>

      <Highlights title="Highlights" items={data.insights} />

      <div className="card">
        <div className="card-title">Value over time</div>
        {data.history.length >= 2 ? (
          <>
            <TrendChart points={data.history} showInvested={data.history.some((p) => p.invested != null)} />
            <div className="legend small muted" style={{ marginTop: 8 }}>
              <span><i className="dot" style={{ background: "var(--accent)" }} />Value</span>
              {data.history.some((p) => p.invested != null) && <span>- - Invested</span>}
            </div>
          </>
        ) : (
          <p className="muted small">
            A point is saved each time you import your holdings, so this fills in as you update them.
          </p>
        )}
      </div>

      <div className="card" style={{ padding: "16px 8px" }}>
        <div className="card-title" style={{ padding: "0 12px" }}>
          <span>Holdings</span>
          <div className="seg">
            {TABS.map((t) => (
              <button key={t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>{t.label}</button>
            ))}
          </div>
        </div>
        <div className="table-wrap">
          <table className="txns holdings">
            <thead>
              <tr>
                <th><button className="th-btn" onClick={() => sortBy("name")}>Holding{arrow("name")}</button></th>
                <th className="r hide-sm">Qty</th>
                <th className="r hide-sm">Avg price</th>
                <th className="r hide-sm">Price</th>
                <th className="r"><button className="th-btn" onClick={() => sortBy("value")}>Value{arrow("value")}</button></th>
                <th className="r"><button className="th-btn" onClick={() => sortBy("pnl_pct")}>Returns{arrow("pnl_pct")}</button></th>
                <th className="hide-sm"><button className="th-btn" onClick={() => sortBy("weight")}>Weight{arrow("weight")}</button></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => (
                <tr key={h.holding_id}>
                  <td className="desc">
                    <b>{h.name}</b>
                    <small>{h.type === "mf" ? "Mutual fund" : "Stock"} · {h.platform}</small>
                  </td>
                  <td className="r num hide-sm">{Number(h.quantity.toFixed(3))}</td>
                  <td className="r num hide-sm">{inrExact(h.avg_price)}</td>
                  <td className="r num hide-sm">{inrExact(h.current_price)}{!h.price_known && <span className="badge" title="No current price">?</span>}</td>
                  <td className="r num" style={{ fontWeight: 600 }}>{inr(h.value)}</td>
                  <td className={`r num ${h.pnl >= 0 ? "pos" : "neg"}`}>
                    {sign(h.pnl)}{inr(Math.abs(h.pnl))}
                    {h.pnl_pct !== null && <small style={{ display: "block", fontWeight: 600 }}>{sign(h.pnl_pct)}{Math.abs(h.pnl_pct)}%</small>}
                  </td>
                  <td className="hide-sm weight-cell">
                    <span className="num small">{h.weight}%</span>
                    <div className="bar"><i style={{ width: `${Math.min(100, h.weight)}%`, background: TYPE_COLORS[h.type] }} /></div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Investments() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "sips" ? "sips" : "portfolio";
  const pick = (t) => setParams(t === "portfolio" ? {} : { tab: t }, { replace: true });
  const tabs = (
    <div className="seg" style={{ alignSelf: "flex-start" }}>
      <button className={tab === "portfolio" ? "on" : ""} onClick={() => pick("portfolio")}>Portfolio</button>
      <button className={tab === "sips" ? "on" : ""} onClick={() => pick("sips")}>SIPs</button>
    </div>
  );
  return tab === "sips" ? <Sips tabs={tabs} /> : <Portfolio tabs={tabs} />;
}

export default Investments;
