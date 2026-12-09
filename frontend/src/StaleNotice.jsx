import { Link } from "react-router-dom";
import { fullDate } from "./api";

// Shown when the newest transaction is more than a week old.
function StaleNotice({ dataThrough, staleDays }) {
  if (!dataThrough || staleDays <= 7) return null;
  return (
    <div className="notice warn">
      Your data goes up to {fullDate(dataThrough)} ({staleDays} days ago).{" "}
      <Link to="/import" style={{ textDecoration: "underline" }}>Import a newer statement</Link> to bring everything up to date.
    </div>
  );
}

export default StaleNotice;
