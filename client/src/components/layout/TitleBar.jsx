import { useAppState } from "../../state/AppStateContext.jsx";
import { inr } from "../../utils/format.js";

export default function TitleBar() {
  const { verdict } = useAppState();
  const p = verdict?.profile_used;

  return (
    <div className="titlebar">
      <div>
        <h1>Scholarship finder</h1>
        <p>
          Tell it about yourself, see which government scholarships will
          actually accept your application, and ask anything about the
          paperwork.
        </p>
      </div>
      {p && (
        <div className="chips">
          {/* what the server actually checked (cleaned up, e.g. "up" -> "UP") */}
          <span className="chip">{p.state || "Any state"}</span>
          <span className="chip">{p.category}</span>
          <span className="chip">
            {p.course_level} · Year {p.year_of_study}
          </span>
          <span className="chip">{inr(p.income)}</span>
        </div>
      )}
    </div>
  );
}
