import { useAppState } from "../../state/AppStateContext.jsx";
import { useSummaryStats } from "../../hooks/useSummaryStats.js";
import { useChat } from "../../hooks/useChat.js";
import EligibleCard from "./EligibleCard.jsx";
import PossibleCard from "./PossibleCard.jsx";
import NearMissCard from "./NearMissCard.jsx";

function EmptyState() {
  return (
    <div className="card empty">
      <h2>Start with your details</h2>
      <p>
        Eligibility is decided by comparing numbers, so it runs as exact rule
        checks rather than a text search. Once you have your list, ask
        follow-up questions and the documents get searched for the answer.
      </p>
    </div>
  );
}

export default function ResultsSection() {
  const { verdict } = useAppState();
  const { eligibleCount, possibleCount } = useSummaryStats();
  const { askAbout } = useChat();

  if (!verdict) {
    return (
      <section id="results" className="results" aria-label="Results">
        <EmptyState />
      </section>
    );
  }

  const heading =
    eligibleCount === 0
      ? possibleCount > 0
        ? "No confirmed match yet"
        : "Nothing matches these details"
      : `${eligibleCount} scheme${eligibleCount > 1 ? "s" : ""} will accept you`;

  return (
    <section id="results" className="results" aria-label="Results">
      <h2 className="section-title">{heading}</h2>
      <div className="grid grid--cards">
        {verdict.eligible.map((s) => (
          <EligibleCard key={s.id} scheme={s} onAsk={askAbout} />
        ))}
      </div>

      {possibleCount > 0 && (
        <>
          <h2 className="section-title section-title--sub">
            You might qualify: we need one more detail
          </h2>
          <div className="grid grid--cards">
            {verdict.possible.map((s) => (
              <PossibleCard key={s.id} scheme={s} />
            ))}
          </div>
        </>
      )}

      {verdict.near_misses.length > 0 && (
        <>
          <h2 className="section-title section-title--sub">
            Close, but one thing blocks you
          </h2>
          <div className="grid grid--cards">
            {verdict.near_misses.map((s) => (
              <NearMissCard key={s.id} scheme={s} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
