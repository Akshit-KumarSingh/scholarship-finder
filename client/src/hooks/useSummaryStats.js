// Derived numbers for the summary + insight cards (no state of its own).
import { useAppState } from "../state/AppStateContext.jsx";

export function useSummaryStats() {
  const { verdict } = useAppState();

  const eligibleCount = verdict?.eligible_count ?? 0;
  const possibleCount = verdict?.possible?.length ?? 0;
  const nearCount = verdict?.near_misses?.length ?? 0;
  const checked = eligibleCount + possibleCount + nearCount;
  const verifiedCount = verdict
    ? verdict.eligible.filter((s) => s.verified).length
    : 0;
  const verifiedPct = eligibleCount
    ? Math.round((verifiedCount / eligibleCount) * 100)
    : 0;

  // A small minimum keeps tiny counts visible, but 0 must draw no bar at all.
  const pct = (n) =>
    checked && n ? Math.max(4, Math.round((n / checked) * 100)) : 0;

  return {
    hasVerdict: Boolean(verdict),
    eligibleCount,
    possibleCount,
    nearCount,
    verifiedCount,
    verifiedPct,
    pct,
  };
}
