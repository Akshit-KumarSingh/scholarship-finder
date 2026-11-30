import { z } from "zod";

/*
 * Input checking for the API and for the arguments the LLM sends to
 * check_eligibility. Same rules in both places, so a bad value can't sneak in
 * through the agent either.
 *
 * Numbers sent as strings ("4") are converted to numbers, because HTML inputs
 * and LLMs both produce strings sometimes. Empty strings mean "not given".
 */

const blank = (v) => (v === "" || v === null ? undefined : v);
const upper = (v) => (typeof v === "string" ? v.trim().toUpperCase() : v);

const optionalNumber = (label, min, max) =>
  z.preprocess(
    blank,
    z.coerce
      .number({ invalid_type_error: `${label} must be a number` })
      .min(min, `${label} must be at least ${min}`)
      .max(max, `${label} must be at most ${max}`)
      .optional(),
  );

const optionalEnum = (values) =>
  z.preprocess((v) => blank(upper(v)), z.enum(values).optional());

export const CATEGORIES = ["GENERAL", "OBC", "SC", "ST", "EWS", "MINORITY"];

export const ProfileSchema = z.object({
  income: z.preprocess(
    blank,
    z.coerce
      .number({
        required_error: "income is required",
        invalid_type_error: "income must be a number (rupees)",
      })
      .min(0, "income cannot be negative"),
  ),
  category: z.preprocess(
    upper,
    z.enum(CATEGORIES, {
      errorMap: () => ({ message: `category must be one of ${CATEGORIES.join(", ")}` }),
    }),
  ),
  state: z.preprocess((v) => blank(upper(v)), z.string().max(40).optional()),
  course_level: optionalEnum(["UG", "PG", "DIPLOMA", "SCHOOL"]),
  year_of_study: optionalNumber("year_of_study", 1, 10),
  gender: optionalEnum(["MALE", "FEMALE", "OTHER"]),
  marks_pct: optionalNumber("marks_pct", 0, 100),
  board_percentile: optionalNumber("board_percentile", 0, 100),
  disability: z.preprocess(
    (v) => (v === "true" ? true : v === "false" ? false : blank(v)),
    z.boolean().optional(),
  ),
});

export const ChatSchema = z.object({
  message: z
    .string({ required_error: "message is required" })
    .trim()
    .min(1, "message is required")
    .max(2000, "message is too long (2000 characters max)"),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(8000),
      }),
    )
    .max(30)
    .default([]),
  profile: ProfileSchema.nullish(),
});

/* ---------------- Login ---------------- */

const email = z
  .string({ required_error: "email is required" })
  .trim()
  .toLowerCase()
  .email("email is not valid")
  .max(254);

// bcrypt only uses the first 72 bytes of a password, so longer ones are refused
// rather than silently cut.
const password = z
  .string({ required_error: "password is required" })
  .min(8, "password must be at least 8 characters")
  .refine((p) => Buffer.byteLength(p, "utf8") <= 72, "password is too long (72 bytes max)");

// Any extra key in the request (like role: "admin") is dropped by zod.
export const RegisterSchema = z.object({
  name: z.string({ required_error: "name is required" }).trim().min(1, "name is required").max(80),
  email,
  password,
});

export const LoginSchema = z.object({
  email,
  password: z.string({ required_error: "password is required" }).min(1, "password is required").max(200),
});

export const RoleChangeSchema = z.object({
  role: z.enum(["viewer", "admin", "superadmin"], {
    errorMap: () => ({ message: "role must be viewer, admin or superadmin" }),
  }),
});

/* ---------------- Admin: scheme upload ---------------- */

const optionalUrl = z.preprocess(
  (v) => (typeof v === "string" ? v.trim() : v),
  z.union([
    z.literal(""),
    z
      .string()
      .max(500)
      .url("must be a full web address")
      .refine((u) => /^https?:\/\//i.test(u), "must start with http:// or https://"),
  ]),
);

// Text fields that arrive with the PDF (multipart form, so all strings).
export const UploadSchema = z.object({
  name: z.string({ required_error: "name is required" }).trim().min(2, "name is required").max(200),
  scheme_id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/,
      "scheme_id may only use a-z, 0-9 and dashes (like pm-yasasvi), up to 60 characters",
    )
    .optional()
    .or(z.literal("").transform(() => undefined)),
  source_url: optionalUrl.default(""),
  apply_url: optionalUrl.default(""),
  academic_year: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2})?$/, "academic_year looks like 2026-27")
    .default(""),
});

/* ---------------- Admin: review, approve, reject ---------------- */

export const ReviewUpdateSchema = z.object({
  // How many saves the browser's copy has seen; protects against two admins
  // overwriting each other.
  rev: z.number({ required_error: "rev is required (reload the page)" }).int().min(0),
  decisions: z
    .array(
      z.object({
        key: z.string().min(1).max(60),
        decision: z.enum(["approve", "correct", "not_found"]),
        value: z.any().optional(), // checked per field by applyDecision
        note: z.string().max(500).optional(),
      }),
    )
    .max(40)
    .default([]),
  meta: z
    .object({
      academic_year: z.string().trim().regex(/^\d{4}-\d{2}$/, "academic_year looks like 2026-27").optional(),
      source_url: optionalUrl.optional(),
      apply_url: optionalUrl.optional(),
    })
    .default({}),
});

export const RejectSchema = z.object({
  reason: z.string({ required_error: "a reason is required" }).trim().min(3, "give a short reason").max(500),
});

/** Turn a zod error into one readable line for a 400 response. */
export function describeError(err) {
  return err.issues
    .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
    .join("; ");
}
