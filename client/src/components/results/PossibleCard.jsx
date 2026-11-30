import VerifiedBadge from "../common/VerifiedBadge.jsx";
import { describeUnchecked } from "../../utils/format.js";

export default function PossibleCard({ scheme: s }) {
  return (
    <article className="card scheme scheme--possible">
      <VerifiedBadge verified={s.verified} />
      <h3>{s.name}</h3>
      <ul className="scheme__unchecked">
        {s.unchecked.map((u) => (
          <li key={u}>{describeUnchecked(u)}</li>
        ))}
      </ul>
      <p className="scheme__hint">Fill this in above and check again.</p>
    </article>
  );
}
