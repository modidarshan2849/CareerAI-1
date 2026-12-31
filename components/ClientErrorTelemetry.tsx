"use client";
import { useEffect, useRef } from "react";

export function ClientErrorTelemetry() {
  const seenRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const report = (kind: string, message: string, meta?: Record<string, unknown>) => {
      const key = `${kind}:${message}`.slice(0, 180);
      if (seenRef.current.has(key)) return;
      seenRef.current.add(key);

      const payload = {
        kind,
        message: String(message || "unknown").slice(0, 500),
        path: typeof window !== "undefined" ? window.location.pathname : "",
        viewport: typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "",
        ua: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 160) : "",
        autoHealSuggested: /418|hydration|Cannot access|ReferenceError|CHUNK_LOAD/i.test(message),
        ts: new Date().toISOString(),
        ...meta,
      };

      try {
        navigator.sendBeacon?.("/api/ops/client-error", JSON.stringify(payload));
      } catch {
        fetch("/api/ops/client-error", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          keepalive: true,
        }).catch(() => {});
      }
    };

    const onError = (ev: ErrorEvent) => {
      const msg = ev?.message || ev?.error?.message || "window error";
      report("client_error", msg, { filename: ev?.filename, lineno: ev?.lineno });
    };
    const onRejection = (ev: PromiseRejectionEvent) => {
      const reason = ev?.reason instanceof Error ? ev.reason.message : String(ev?.reason || "unhandled rejection");
      report("unhandled_rejection", reason);
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
