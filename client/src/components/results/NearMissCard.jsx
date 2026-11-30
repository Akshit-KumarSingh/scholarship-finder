import VerifiedBadge from "../common/VerifiedBadge.jsx";
import { describeUnchecked } from "../../utils/format.js";

export default function NearMissCard({ scheme: s }) {
  return (
    <article className="card scheme scheme--near">
      <VerifiedBadge verified={s.verified} />
      <h3>{s.name}</h3>
      <p className="scheme__reason">{s.reason}</p>
      {s.unchecked?.length > 0 && (
        <p className="scheme__hint">
          Also not checked: {s.unchecked.map(describeUnchecked).join("; ")}
        </p>
      )}
    </article>
  );
}
