import { useState } from "react";
import { Link } from "react-router-dom";

// A short list of things worth noticing. Shows the first few; the rest sit behind one button.
// items: [{ tone, text, to?, cta? }]
function Highlights({ title = "Worth a look", items, limit = 3 }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, limit);
  const hidden = items.length - shown.length;
  return (
    <div className="card hl">
      <div className="card-title"><span>{title}</span></div>
      <ul className="hl-list">
        {shown.map((it, i) => (
          <li key={it.text + i}>
            <i className={`dot ${it.tone || ""}`} />
            <span className="hl-text">{it.text}</span>
            {it.to && <Link to={it.to} className="hl-cta">{it.cta || "Open"}</Link>}
          </li>
        ))}
      </ul>
      {(hidden > 0 || (all && items.length > limit)) && (
        <button type="button" className="link-btn" onClick={() => setAll((a) => !a)}>
          {all ? "Show less" : `Show ${hidden} more`}
        </button>
      )}
    </div>
  );
}

export default Highlights;
