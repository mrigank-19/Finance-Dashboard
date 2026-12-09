import { useEffect, useState } from "react";

// Placeholder while a page fetches its data. It says what is being worked on, and if the wait runs
// long it says so, because a wait you understand feels shorter than one you don't.
function Loading({ label = "Loading your numbers" }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="loading-page" role="status" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <div className="sk sk-title" />
      <p className="loading-note">{slow ? "Still working. Larger files take a little longer." : `${label}…`}</p>
      <div className="sk sk-card" />
      <div className="sk sk-card tall" />
    </div>
  );
}

export default Loading;
