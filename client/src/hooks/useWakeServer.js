import { useEffect } from "react";
import { wakeServer } from "../api/index.js";

// Wake a sleeping free-tier server while the student fills in the form.
export function useWakeServer() {
  useEffect(() => {
    wakeServer();
  }, []);
}
