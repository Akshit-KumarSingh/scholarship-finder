import Icon from "../common/Icon.jsx";
import VerifiedBadge from "../common/VerifiedBadge.jsx";
import { prettyDate } from "../../utils/format.js";

export default function EligibleCard({ scheme: s, onAsk }) {
  return (
    <article className="card scheme">
      <VerifiedBadge verified={s.verified} />
      <div className="card__head">
        <h3>{s.name}</h3>
        {s.apply_url && (
          <a
            className="round-btn"
            href={s.apply_url}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open the official page for ${s.name}`}
            title="Open the official page"
          >
            <Icon.Arrow />
          </a>
        )}
      </div>
      <p className="scheme__amount">{s.benefit_amount}</p>
      <dl className="scheme__meta">
        <div>
          <dt>Closes</dt>
          <dd>{prettyDate(s.deadline)}</dd>
        </div>
        <div>
          <dt>Run by</dt>
          <dd>{s.authority}</dd>
        </div>
      </dl>
      <div className="scheme__foot">
        <button type="button" className="ghost" onClick={() => onAsk(s)}>
          <Icon.Sparkle /> Ask what documents it needs
        </button>
      </div>
    </article>
  );
}
