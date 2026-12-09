// Colours for the 0-100 health score and its factor bars.
export const bandColor = (score) =>
  score >= 80 ? "var(--pos)" : score >= 60 ? "var(--accent)" : score >= 40 ? "var(--c4)" : "var(--neg)";

// share of a factor's points -> bar status (reuses the budget bar colours)
export const pointsStatus = (points, max) => {
  const r = points / max;
  return r >= 0.8 ? "ok" : r >= 0.5 ? "warn" : "over";
};
