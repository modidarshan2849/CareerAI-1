"use client";

import React from "react";

export interface AdSlotProps {
  slotId: string;
  format?: "horizontal" | "rectangle" | "vertical" | "sidebar";
  className?: string;
  isProUser?: boolean;
}

export function AdSlot({
  slotId,
  format = "horizontal",
  className = "",
  isProUser = false,
}: AdSlotProps) {
  const clientId = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;

  if (isProUser || !clientId || !clientId.trim()) {
    return null;
  }

  return (
    <aside
      aria-label="Sponsored"
      data-ad-slot={slotId}
      data-ad-format={format}
      className={`w-full overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 text-center ${className}`.trim()}
    >
      <ins
        className="adsbygoogle block"
        style={{ display: "block" }}
        data-ad-client={clientId}
        data-ad-slot={slotId}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </aside>
  );
}
