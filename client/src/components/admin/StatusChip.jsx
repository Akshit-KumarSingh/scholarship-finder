import { STATUS_LABEL, STATUS_TONE, FIELD_STATUS_LABEL, FIELD_STATUS_TONE } from "../../utils/adminLabels.js";

export function StatusChip({ status }) {
  return <span className={`chip chip--${STATUS_TONE[status] ?? "muted"}`}>{STATUS_LABEL[status] ?? status}</span>;
}

export function FieldStatusChip({ status }) {
  return <span className={`chip chip--${FIELD_STATUS_TONE[status] ?? "muted"}`}>{FIELD_STATUS_LABEL[status] ?? status}</span>;
}
