// Turns the raw form (all strings) into the profile object the server expects.
export function toProfile(form) {
  return {
    income: Number(form.income) || 0,
    category: form.category,
    state: form.state,
    course_level: form.course_level,
    year_of_study: Number(form.year_of_study),
    gender: form.gender,
    marks_pct: form.marks_pct === "" ? undefined : Number(form.marks_pct),
    board_percentile:
      form.board_percentile === "" ? undefined : Number(form.board_percentile),
    disability: form.disability,
  };
}
