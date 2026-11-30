// HOOKS LAYER — form submission logic.
// UI calls onCheck → this hook flips loading in State → calls the API
// → stores the result back in State.

import { useAppState } from "../state/AppStateContext.jsx";
import { checkEligibility } from "../api/index.js";
import { toProfile } from "../utils/profile.js";

export function useEligibility() {
  const { form, setForm, verdict, setVerdict, checking, setChecking, setError } =
    useAppState();

  // set("income") returns an onChange handler for that field
  const set = (key) => (e) =>
    setForm((f) => ({
      ...f,
      [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value,
    }));

  async function onCheck(e) {
    e.preventDefault();
    setError(null);
    setChecking(true);
    try {
      setVerdict(await checkEligibility(toProfile(form)));
    } catch (err) {
      setError(err.message);
    } finally {
      setChecking(false);
    }
  }

  return { form, set, verdict, checking, onCheck };
}
