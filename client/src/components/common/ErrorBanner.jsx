import { useAppState } from "../../state/AppStateContext.jsx";

export default function ErrorBanner() {
  const { error } = useAppState();
  return error ? <div className="error">{error}</div> : null;
}
