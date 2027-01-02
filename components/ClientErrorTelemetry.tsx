"use client";

import { useEffect } from "react";

export function ClientErrorTelemetry() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    const sent = new Set<string>();
    const sendBeaconError = (kind: string, message: string, autoHealSuggested = false) => {
      const cleanMsg = String(message || "").replace(/\s+/g, " ").trim().slice(0, 480);
      if (!cleanMsg) return;
      const path = window.location.pathname || "/";
      const key = `${kind}::${path}::${cleanMsg.slice(0, 120)}`;
      if (sent.has(key) || sent.size >= 15) return;
      sent.add(key);

      const payload = JSON.stringify({
        kind,
        message: cleanMsg,
        path,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        ua: (navigator.userAgent || "").slice(0, 160),
        autoHealSuggested,
        ts: new Date().toISOString(),
      });

      try {
        if (typeof navigator.sendBeacon === "function") {
          navigator.sendBeacon("/api/ops/client-error", new Blob([payload], { type: "application/json" }));
        } else {
          fetch("/api/ops/client-error", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload,
            keepalive: true,
          }).catch(() => {});
        }
      } catch {}
    };

    const onError = (event: ErrorEvent) => {
      const msg = event?.error?.message || event?.message || "Uncaught runtime error";
      const isHydration = /#418|#423|hydration/i.test(msg);
      sendBeaconError(isHydration ? "hydration_error" : "window_error", msg, isHydration);
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event?.reason;
      const msg = typeof reason === "string" ? reason : reason?.message || "Unhandled promise rejection";
      sendBeaconError("unhandled_rejection", msg, false);
    };

    const origConsoleError = console.error;
    console.error = (...args: any[]) => {
      try {
        const msg = args
          .map((a) => (typeof a === "string" ? a : a instanceof Error ? a.message : ""))
          .filter(Boolean)
          .join(" ");
        if (msg && !/\/api\/ops\/client-error/i.test(msg)) {
          const isHydration = /#418|#423|hydration|minified react error/i.test(msg);
          sendBeaconError(isHydration ? "react_console_error" : "console_error", msg, isHydration);
        }
      } catch {}
      origConsoleError.apply(console, args);
    };

    const origFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await origFetch(input, init);
      try {
        const urlStr = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url || "";
        if (res.status >= 500 && urlStr.includes("/api/") && !urlStr.includes("/api/ops/client-error") && !urlStr.includes("/api/jobs/verified")) {
          const cleanPath = urlStr.replace(window.location.origin, "").split("?")[0];
          sendBeaconError("api_5xx", `HTTP ${res.status} on ${cleanPath}`, false);
        }
      } catch {}
      return res;
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      console.error = origConsoleError;
      window.fetch = origFetch;
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}

export default ClientErrorTelemetry;
