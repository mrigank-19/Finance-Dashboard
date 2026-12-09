// Date ranges for reports. Everything is plain "YYYY-MM-DD" strings, so time zones can't shift a day.
import { shiftMonth } from "./api";

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y, m) => new Date(y, m, 0).getDate(); // m is 1-12; day 0 of the next month is the last day of this one

// "2026-10" -> the whole month
export function monthRange(ym) {
  const [y, m] = ym.split("-").map(Number);
  return { start: iso(y, m, 1), end: iso(y, m, lastDay(y, m)) };
}

// the n calendar months ending with the month `endYm`
export function lastMonthsRange(endYm, n) {
  return { start: monthRange(shiftMonth(endYm, -(n - 1))).start, end: monthRange(endYm).end };
}

// Indian financial year (1 Apr to 31 Mar) that contains the given date
export function financialYear(isoDate) {
  const [y, m] = isoDate.split("-").map(Number);
  const from = m >= 4 ? y : y - 1;
  return { start: iso(from, 4, 1), end: iso(from + 1, 3, 31), label: `FY ${from}-${String(from + 1).slice(2)}` };
}
