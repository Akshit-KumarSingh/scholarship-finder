import { useEffect, useRef } from "react";

/** Call `fn` every `ms` while `active` is true (e.g. while a job is running). */
export function usePolling(fn, active, ms = 3000) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => saved.current(), ms);
    return () => clearInterval(t);
  }, [active, ms]);
}
