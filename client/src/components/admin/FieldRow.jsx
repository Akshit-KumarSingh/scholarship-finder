// One extracted field on the review screen: what the model found, the exact
// text it quoted from the PDF (and whether code found that text on that
// page), and the three human choices.
import { useState } from "react";
import { FieldStatusChip } from "./StatusChip.jsx";
import ValueEditor from "./ValueEditor.jsx";
import { showValue, when } from "../../utils/adminLabels.js";

const isEmpty = (v) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

export default function FieldRow({ spec, field, staged, error, editable, onStage, onUnstage }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(field.value);
  const [note, setNote] = useState("");

  const decisionText = staged
    ? staged.decision === "approve"
      ? `Approve: ${showValue(field.llm_value)}`
      : staged.decision === "not_found"
        ? "Not in the PDF"
        : `Correct to: ${showValue(staged.value)}`
    : null;

  return (
    <div className={`field-row${!field.review && !staged ? " field-row--open" : ""}${error ? " field-row--error" : ""}`} id={`field-${spec.key}`}>
      <div className="field-row__head">
        <div>
          <strong>{spec.label}</strong>
          {spec.required && <span className="req" title="Required"> *</span>}
          <code className="field-row__key">{spec.key}</code>
        </div>
        <FieldStatusChip status={field.review?.decision === "not_found" ? "confirmed_missing" : field.status} />
      </div>

      <dl className="field-row__values">
        <div>
          <dt>Model found</dt>
          <dd className={spec.kind === "prose" ? "prose" : ""}>{showValue(field.llm_value)}</dd>
        </div>
        {field.review && (
          <div>
            <dt>Current value</dt>
            <dd className={spec.kind === "prose" ? "prose" : ""}>{showValue(field.value)}</dd>
          </div>
        )}
      </dl>

      {field.evidence?.length > 0 && (
        <ul className="evidence">
          {field.evidence.map((ev, i) => (
            <li key={i}>
              <span className={`chip chip--${ev.match === "exact" || ev.match === "fuzzy" ? "good" : "bad"}`}>
                p.{ev.page} · {ev.match === "exact" ? "quote found" : ev.match === "fuzzy" ? "close match" : "not found on page"}
              </span>
              <q>{ev.text}</q>
            </li>
          ))}
        </ul>
      )}
      {field.reasons?.length > 0 && !field.review && (
        <ul className="reasons">
          {field.reasons.map((r, i) => (
            <li key={i}>⚠ {r}</li>
          ))}
        </ul>
      )}

      {field.review && !staged && (
        <p className="field-row__done">
          ✓ {field.review.decision === "not_found" ? "Confirmed not in the PDF" : field.review.decision === "approve" ? "Approved" : "Corrected"} by{" "}
          {field.review.by} · {when(field.review.at)}
          {field.review.note && <> · “{field.review.note}”</>}
        </p>
      )}

      {staged && (
        <p className="field-row__staged">
          Unsaved: {decisionText}
          {editable && (
            <button type="button" className="link" onClick={onUnstage}>
              undo
            </button>
          )}
        </p>
      )}
      {error && <p className="field-row__err">{error}</p>}

      {editable && !editing && (
        <div className="field-row__actions">
          <button type="button" className="ghost" disabled={isEmpty(field.llm_value)} onClick={() => onStage("approve")}>
            ✓ Approve model value
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setDraft(field.value);
              setEditing(true);
            }}
          >
            ✎ Correct
          </button>
          {!spec.required && (
            <button type="button" className="ghost" onClick={() => onStage("not_found")}>
              ∅ Not in the PDF
            </button>
          )}
        </div>
      )}

      {editable && editing && (
        <div className="field-row__editor form">
          <ValueEditor spec={spec} value={draft} onChange={setDraft} />
          <input placeholder="Note (optional), e.g. 'page 2 says 60%'" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="field-row__actions">
            <button
              type="button"
              className="btn btn--small"
              onClick={() => {
                onStage("correct", { value: draft, ...(note ? { note } : {}) });
                setEditing(false);
              }}
            >
              Use this value
            </button>
            <button type="button" className="ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
