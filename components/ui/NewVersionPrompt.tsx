"use client";

import { useEffect, useRef, useState } from "react";

/**
 * "A newer version is ready" (owner report 29 Nov 2026: a phone kept showing yesterday's form after a release,
 * because an open app keeps the code it loaded). Remembers the build it started with, checks /api/version when the
 * app comes back to the front and every 10 minutes, and offers a one-tap refresh. Never reloads by itself, so
 * nobody loses a form they're filling in.
 */
export default function NewVersionPrompt() {
  const started = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const response = await fetch("/api/version", { cache: "no-store" });
        if (!response.ok) return;
        const sha = String(((await response.json()) as { commitSha?: unknown }).commitSha ?? "");
        if (!sha || cancelled) return;
        if (!started.current) started.current = sha;
        else if (sha !== started.current) setReady(true);
      } catch {
        // Offline or the check failed: try again next time.
      }
    };
    void check();
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(check, 10 * 60 * 1000);
    return () => { cancelled = true; document.removeEventListener("visibilitychange", onVisible); window.clearInterval(timer); };
  }, []);
  if (!ready) return null;
  return (
    <div className="lf-new-version" role="status">
      <span>A newer version of Legacy Fortress is ready.</span>
      <button type="button" onClick={() => window.location.reload()}>Refresh</button>
    </div>
  );
}
