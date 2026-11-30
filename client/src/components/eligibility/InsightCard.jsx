import { useSummaryStats } from "../../hooks/useSummaryStats.js";
import Icon from "../common/Icon.jsx";

export default function InsightCard() {
  const { hasVerdict, eligibleCount, verifiedPct } = useSummaryStats();

  return (
    <section className="card card--insight" aria-label="Note">
      <span className="insight__tag">
        <Icon.Bulb /> Insight
      </span>
      {hasVerdict && eligibleCount > 0 ? (
        <>
          <p className="insight__big">{verifiedPct}%</p>
          <p className="insight__title">of your matches are verified</p>
        </>
      ) : (
        <p className="insight__title insight__title--solo">Rules change every academic year</p>
      )}
      <p className="insight__text">
        Confirm anything you read here against the official portal before you apply.
      </p>
    </section>
  );
}
