"use client";

import React, { useEffect, useRef } from "react";

interface AdSlotProps {
  slotId: string;
  format?: "horizontal" | "sidebar" | "in-feed";
  isProUser?: boolean;
  className?: string;
}

export function AdSlot({
  slotId,
  format = "horizontal",
  className = ""
}: AdSlotProps) {
  const pushedRef = useRef(false);
  const heightClass =
    format === "sidebar"
      ? "min-h-[250px]"
      : format === "in-feed"
      ? "min-h-[110px]"
      : "min-h-[96px]";

  const adClient = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;

  useEffect(() => {
    if (!adClient || !slotId || pushedRef.current) return;
    try {
      const w = window as unknown as { adsbygoogle?: unknown[] };
      w.adsbygoogle = w.adsbygoogle || [];
      w.adsbygoogle.push({});
      pushedRef.current = true;
    } catch {}
  }, [adClient, slotId]);

  return (
    <aside
      aria-label="Advertisement"
      className={`w-full rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-center ${heightClass} ${className}`}
    >
      <div className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-slate-400">
        <span>Sponsored</span>
        <span>CareerAI Partner Network</span>
      </div>

      {adClient ? (
        <ins
          className="adsbygoogle block"
          style={{ display: "block" }}
          data-ad-client={adClient}
          data-ad-slot={slotId}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      ) : (
        <div className="flex min-h-[68px] items-center justify-center rounded-lg border border-dashed border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
          Ad Unit ({format}) • Ready for Google AdSense (NEXT_PUBLIC_ADSENSE_CLIENT_ID)
        </div>
      )}
    </aside>
  );
}
