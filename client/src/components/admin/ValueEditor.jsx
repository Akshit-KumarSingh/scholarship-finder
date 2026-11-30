// The right input for each kind of field, so the admin types a real value
// (a number, a date, a list of categories) and not free text the server
// would have to guess at. The server still checks every value.
import { CATEGORY_OPTIONS, LEVEL_OPTIONS } from "../../utils/adminLabels.js";

function Checkboxes({ options, value, onChange }) {
  const set = new Set(value ?? []);
  return (
    <div className="checks">
      {options.map((o) => (
        <label key={o} className="check">
          <input
            type="checkbox"
            checked={set.has(o)}
            onChange={(e) => {
              const next = new Set(set);
              e.target.checked ? next.add(o) : next.delete(o);
              onChange(options.filter((x) => next.has(x)));
            }}
          />
          {o}
        </label>
      ))}
    </div>
  );
}

const num = (s) => (s === "" ? null : Number(s));

export default function ValueEditor({ spec, value, onChange }) {
  const { key, kind } = spec;
  if (key === "eligibility.categories") return <Checkboxes options={CATEGORY_OPTIONS} value={value} onChange={onChange} />;
  if (key === "eligibility.course_levels") return <Checkboxes options={LEVEL_OPTIONS} value={value} onChange={onChange} />;
  if (key === "eligibility.year_of_study") {
    return (
      <input
        defaultValue={(value ?? []).join(", ")}
        placeholder="e.g. 1, 2, 3"
        onChange={(e) => onChange(e.target.value.split(/[,\s]+/).filter(Boolean).map(Number))}
      />
    );
  }
  switch (kind) {
    case "amount":
    case "percent":
    case "percentile":
      return <input type="number" defaultValue={value ?? ""} onChange={(e) => onChange(num(e.target.value))} />;
    case "date":
      return <input type="date" defaultValue={value ?? ""} onChange={(e) => onChange(e.target.value || null)} />;
    case "gender":
      return (
        <select defaultValue={value ?? "ALL"} onChange={(e) => onChange(e.target.value)}>
          <option value="ALL">All genders</option>
          <option value="FEMALE">Female only</option>
          <option value="MALE">Male only</option>
        </select>
      );
    case "boolean":
    case "disability":
      return (
        <select defaultValue={value ? "yes" : "no"} onChange={(e) => onChange(e.target.value === "yes")}>
          <option value="no">No</option>
          <option value="yes">Yes</option>
        </select>
      );
    case "prose":
      return <textarea rows={5} defaultValue={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
    default:
      return (
        <input
          defaultValue={value ?? ""}
          placeholder={kind === "state" ? "State code like UP, or ALL" : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}
