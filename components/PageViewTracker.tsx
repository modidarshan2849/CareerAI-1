"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

function getOrCreateVisitorId(): string {
  try {
    const key = "careerai_visitor_id_v1";
    let id = localStorage.getItem(key);
    if (!id) {
      id =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `v_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return `anon_${Date.now()}`;
  }
}

export function PageViewTracker() {
  const pathname = usePathname();
  const lastSentRef = useRef<string>("");

  useEffect(() => {
    const currentPath = pathname || "/";
    if (currentPath.startsWith("/admin")) return;

    const dedupKey = `${currentPath}:${Math.floor(Date.now() / 5000)}`;
    if (lastSentRef.current === dedupKey) return;
    lastSentRef.current = dedupKey;

    let cancelled = false;
    (async () => {
      try {
        const visitorId = getOrCreateVisitorId();
        let userId: string | null = null;
        try {
          const sb = createClient();
          const { data } = await sb.auth.getUser();
          userId = data.user?.id || null;
        } catch {
          // Anonymous visitor
        }
        if (cancelled) return;

        const payload = JSON.stringify({
          path: currentPath,
          visitorId,
          userId,
          referrer: typeof document !== "undefined" ? document.referrer || null : null,
        });

        if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
          const blob = new Blob([payload], { type: "application/json" });
          navigator.sendBeacon("/api/analytics/pageview", blob);
        } else {
          await fetch("/api/analytics/pageview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload,
            keepalive: true,
          });
        }
      } catch {
        // Non-blocking telemetry
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pathname]);

  return null;
}
