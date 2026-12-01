"use client";

import React, { useEffect, useRef } from "react";

interface GoogleAdBannerProps {
  slotId?: string;
  format?: "auto" | "horizontal" | "rectangle";
  className?: string;
}

export default function GoogleAdBanner({
  slotId,
  format = "horizontal",
  className = "",
}: GoogleAdBannerProps) {
  const pushedRef = useRef(false);
  const clientId = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID || "";
  const resolvedSlot = slotId || process.env.NEXT_PUBLIC_ADSENSE_SLOT_ID || "";

  useEffect(() => {
    if (!clientId || !resolvedSlot || pushedRef.current) return;
    try {
      const w = window as unknown as { adsbygoogle?: unknown[] };
      w.adsbygoogle = w.adsbygoogle || [];
      w.adsbygoogle.push({});
      pushedRef.current = true;
    } catch {}
  }, [clientId, resolvedSlot]);

  if (!clientId || !resolvedSlot) {
    return null;
  }

  return (
    <aside
      aria-label="Sponsored advertisement"
      className={`my-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-center ${className}`}
    >
      <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-slate-400">
        Sponsored
      </div>
      <ins
        className="adsbygoogle block"
        style={{ display: "block" }}
        data-ad-client={clientId}
        data-ad-slot={resolvedSlot}
        data-ad-format={format}
        data-full-width-responsive="true"
      />
    </aside>
  );
}
