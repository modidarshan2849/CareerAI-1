"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function LiveJobsListener({ onRefresh }: { onRefresh?: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [newCount, setNewCount] = useState(0);

  useEffect(() => {
    const channel = supabase
      .channel("verified-jobs-live")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "verified_jobs" },
        (payload: { new?: { is_active?: boolean | null } | null }) => {
          if (payload.new && payload.new.is_active !== false) {
            setNewCount((c) => c + 1);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase]);

  if (newCount === 0) return null;

  return (
    <div className="fixed bottom-5 right-5 z-40">
      <button
        type="button"
        onClick={() => {
          setNewCount(0);
          if (onRefresh) onRefresh();
          else window.location.reload();
        }}
        className="flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg hover:bg-indigo-700"
      >
        <span className="h-2 w-2 animate-ping rounded-full bg-emerald-300" />
        {newCount} new verified {newCount === 1 ? "job" : "jobs"} just added — Refresh
      </button>
    </div>
  );
}
