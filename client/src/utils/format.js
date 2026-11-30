// Pure display helpers: input in, string out. Safe to use anywhere.
import { FIELD_LABEL } from "./constants.js";

export const inr = (n) =>
  Number(n).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  });

export const describeUnchecked = (u) => {
  const [field, ...rest] = u.split(":");
  return `${FIELD_LABEL[field] ?? field}:${rest.join(":")}`;
};

export const prettyDate = (d) => {
  if (!d) return "no deadline listed";
  const dt = new Date(d);
  return Number.isNaN(dt.getTime())
    ? d
    : dt.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
};
