// "Since you were last here": a small snapshot kept in the browser so each visit can show what changed.
const KEY = "fin-last-visit";
const CARD = "fin-since-card";

export function readVisit() {
  try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; }
}
export function saveVisit(v) {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* ignore */ }
}
export function readCard() {
  try { return sessionStorage.getItem(CARD); } catch { return null; }
}
export function writeCard(value) {
  try { sessionStorage.setItem(CARD, value); } catch { /* ignore */ }
}

function ago(ms) {
  const hours = Math.floor(ms / 3600000);
  if (hours < 24) return `${Math.max(1, hours)} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

// prev and now look like { at, networth, latestId }. Returns null when nothing is worth saying.
export function describeVisit(prev, now, recentCount) {
  if (!prev || now.at - prev.at < 3600000) return null;
  const lines = [];
  const diff = Math.round(now.networth - prev.networth);
  if (Math.abs(diff) >= 1) lines.push({ kind: "networth", diff });
  if (now.latestId > prev.latestId) lines.push({ kind: "txns", count: now.newCount, more: now.newCount >= recentCount });
  if (!lines.length) return null;
  return { when: ago(now.at - prev.at), lines };
}
