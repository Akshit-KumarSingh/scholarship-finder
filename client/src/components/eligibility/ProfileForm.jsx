// UI LAYER — "User clicks Submit". Draws the form; all logic is in useEligibility.
import { useEligibility } from "../../hooks/useEligibility.js";
import { CATEGORIES, COURSE_LEVELS, GENDERS } from "../../utils/constants.js";

export default function ProfileForm() {
  const { form, set, checking, onCheck } = useEligibility();

  return (
    <section className="card" id="details" aria-label="Your details">
      <div className="card__head">
        <h2>Your details</h2>
      </div>

      <form onSubmit={onCheck} className="form">
        <label>
          Annual family income
          <input type="number" value={form.income} onChange={set("income")} placeholder="400000" required />
          <span className="hint">In rupees. 4 lakh is 400000.</span>
        </label>

        <div className="row">
          <label>
            Category
            <select value={form.category} onChange={set("category")}>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            State
            <input value={form.state} onChange={set("state")} placeholder="UP" />
          </label>
        </div>

        <div className="row">
          <label>
            Studying
            <select value={form.course_level} onChange={set("course_level")}>
              {COURSE_LEVELS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          <label>
            Year
            <input type="number" min="1" value={form.year_of_study} onChange={set("year_of_study")} />
          </label>
        </div>

        <div className="row">
          <label>
            Gender
            <select value={form.gender} onChange={set("gender")}>
              {GENDERS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          <label>
            Last exam (%)
            <input type="number" value={form.marks_pct} onChange={set("marks_pct")} placeholder="78" />
          </label>
        </div>

        <label>
          Class XII board rank (percentile, optional)
          <input
            type="number"
            value={form.board_percentile}
            onChange={set("board_percentile")}
            placeholder="e.g. 85 if you were in the top 15%"
          />
        </label>

        <label className="check">
          <input type="checkbox" checked={form.disability} onChange={set("disability")} />
          I have a disability certificate
        </label>

        <button type="submit" className="btn" disabled={checking}>
          {checking ? "Checking…" : "Check eligibility"}
        </button>
      </form>
    </section>
  );
}
