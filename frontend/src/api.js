export const API_BASE = "http://127.0.0.1:8000";

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const rupeesExact = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// 1234567 -> ₹12,34,567
export function inr(value) {
  return rupees.format(Number(value) || 0);
}

// ₹261.00 (always 2 decimals, for ledger rows)
export function inrExact(value) {
  return rupeesExact.format(Number(value) || 0);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2026-10-31" -> "31 Oct" (parsed by hand so timezones can't shift the day)
export function shortDate(iso) {
  if (!iso) return "";
  const [, m, d] = String(iso).slice(0, 10).split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]}`;
}

export function fullDate(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

// "2026-10" + 1 -> "2026-11"
export function shiftMonth(month, delta) {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  const year = Math.floor(index / 12);
  const monthNumber = (index % 12) + 1;
  return `${year}-${String(monthNumber).padStart(2, "0")}`;
}

export function daysLabel(days) {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days > 1) return `in ${days} days`;
  if (days === -1) return "1 day ago";
  return `${Math.abs(days)} days ago`;
}

// A readable name for a ledger row: the merchant if known, otherwise the payee
// pulled out of a bank string like "UPI/CTRLX TECHNOLO/UTIB/6304.../note".
export function displayName(txn) {
  if (txn.merchant) return txn.merchant;
  const d = txn.description || "";
  const match =
    d.match(/^(?:REV-)?UPI\/([^/]+)/) ||
    d.match(/^PCD\/\d+\/([^/]+)/) ||
    d.match(/^Recd:IMPS\/\d+\/([^/]+)/);
  return match ? match[1].trim() : d;
}

export function pctLabel(pct) {
  const value = Math.abs(pct);
  return value >= 500 ? "500%+" : `${value}%`;
}

// 62 -> "5 yr 2 mo", 14 -> "1 yr 2 mo", 3 -> "3 mo"
export function monthsLabel(months) {
  const m = Math.max(0, Math.round(months));
  const y = Math.floor(m / 12);
  const rest = m % 12;
  if (y === 0) return `${rest} mo`;
  return rest === 0 ? `${y} yr` : `${y} yr ${rest} mo`;
}

// "2030-03-05" -> "Mar 2030"
export function monthYear(iso) {
  if (!iso) return "";
  const [y, m] = String(iso).slice(0, 10).split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
}
