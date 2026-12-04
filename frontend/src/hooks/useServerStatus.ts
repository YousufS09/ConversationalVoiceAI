import { useEffect, useState } from "react";
import { checkHealth } from "../lib/api";

export type ServerStatus = "checking" | "online" | "offline" | "unconfigured";

const RECHECK_ONLINE_MS = 60_000;
const RECHECK_OFFLINE_MS = 5_000; // come back quickly once the server starts

/** Polls /health so problems show up before the user tries to talk. */
export function useServerStatus(): ServerStatus {
  const [status, setStatus] = useState<ServerStatus>("checking");

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      const health = await checkHealth();
      if (cancelled) return;
      const next: ServerStatus = !health.online
        ? "offline"
        : health.configured
          ? "online"
          : "unconfigured";
      setStatus(next);
      timer = setTimeout(check, next === "online" ? RECHECK_ONLINE_MS : RECHECK_OFFLINE_MS);
    };

    // Re-check straight away when the user comes back to the tab.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void check();
    };

    void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return status;
}
