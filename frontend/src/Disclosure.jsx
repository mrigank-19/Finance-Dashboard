import { useId, useState } from "react";

// A section that stays folded until asked. When closed it can show a one-line summary,
// so people see the gist without the detail taking over the page.
function Disclosure({ title, summary, defaultOpen = false, className = "", children }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className={`disc ${open ? "open" : ""} ${className}`.trim()}>
      <button type="button" className="disc-head" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span className="disc-title">{title}</span>
        {summary && !open && <span className="disc-sum">{summary}</span>}
        <svg className="disc-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <div className="disc-body" id={id}>
        <div className="disc-inner">{children}</div>
      </div>
    </section>
  );
}

export default Disclosure;
