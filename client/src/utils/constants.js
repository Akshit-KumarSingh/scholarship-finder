// Fixed values used by the form. No React, no fetching — just data.

export const BLANK_FORM = {
  income: "",
  category: "OBC",
  state: "UP",
  course_level: "UG",
  year_of_study: "1",
  gender: "MALE",
  marks_pct: "",
  board_percentile: "",
  disability: false,
};

export const CATEGORIES = ["GENERAL", "OBC", "SC", "ST", "EWS", "MINORITY"];

export const COURSE_LEVELS = [
  { value: "SCHOOL", label: "School" },
  { value: "DIPLOMA", label: "Diploma" },
  { value: "UG", label: "Undergraduate" },
  { value: "PG", label: "Postgraduate" },
];

export const GENDERS = [
  { value: "MALE", label: "Male" },
  { value: "FEMALE", label: "Female" },
  { value: "OTHER", label: "Other" },
];

// "marks_pct: needs 80% minimum" -> "Marks: needs 80% minimum"
export const FIELD_LABEL = {
  income: "Income",
  category: "Category",
  state: "State",
  course_level: "Course",
  year_of_study: "Year",
  gender: "Gender",
  marks_pct: "Marks",
  board_percentile: "Board rank",
  disability: "Disability",
};
