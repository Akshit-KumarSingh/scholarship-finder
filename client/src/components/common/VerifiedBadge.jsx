// Shown at the top of every scheme card, so a student always knows whether
// the details were checked by a human against the official PDF.
export default function VerifiedBadge({ verified }) {
  return verified ? (
    <span className="tag tag--ok scheme__badge" title="A person checked every field against the official document">
      ✓ Verified
    </span>
  ) : (
    <span className="tag tag--warn scheme__badge" title="Not yet checked against the official document. Confirm on the official portal.">
      ! Unverified
    </span>
  );
}
