import { useSummaryStats } from "../../hooks/useSummaryStats.js";
import ProgressBar from "../common/ProgressBar.jsx";

export default function SummaryCard() {
  const { hasVerdict, eligibleCount, possibleCount, nearCount, verifiedCount, pct } =
    useSummaryStats();

  return (
    <section className="card" aria-label="Summary">
      <div className="card__head">
        <h2>Schemes you qualify for</h2>
      </div>

      <div className="bignum">
        <span className="bignum__value">{hasVerdict ? eligibleCount : "–"}</span>
        {hasVerdict && eligibleCount > 0 && (
          <span className="pill-badge">
            <span className="pill-badge__dot" /> {pct(eligibleCount)}% match
          </span>
        )}
      </div>

      <div className="bars">
        <ProgressBar label="Eligible" count={eligibleCount} width={pct(eligibleCount)} color="green" />
        <ProgressBar label="Might qualify, one detail missing" count={possibleCount} width={pct(possibleCount)} color="orange" />
        <ProgressBar label="Close, one rule blocks you" count={nearCount} width={pct(nearCount)} color="blue" />
        <ProgressBar label="Verified against official docs" count={verifiedCount} width={pct(verifiedCount)} color="pink" />
      </div>
    </section>
  );
}
