"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { HubJobList } from "@/components/HubJobList";

export interface RoleJobItem {
  id: string;
  title: string;
  company: string;
  location: string;
  salary_range?: string | null;
  work_mode?: string | null;
  job_type?: string | null;
  sponsorship_status?: string | null;
}

export function GatedRoleViewMore({
  initialJobs,
  extraJobs,
}: {
  initialJobs: RoleJobItem[];
  extraJobs: RoleJobItem[];
}) {
  const [canViewMore, setCanViewMore] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) {
      setChecked(true);
      return;
    }
    const sb = createClient(url, anon);
    sb.auth
      .getUser()
      .then(async ({ data }) => {
        const user = data?.user;
        if (!user) {
          setChecked(true);
          return;
        }
        const { data: profile } = await sb
          .from("profiles")
          .select("is_pro, subscription_status, is_admin, role")
          .eq("id", user.id)
          .maybeSingle();
        const status = String(profile?.subscription_status || "").toLowerCase();
        const role = String(profile?.role || "").toLowerCase();
        const allowed = Boolean(profile?.is_pro) || Boolean(profile?.is_admin) || role === "admin" || status === "active" || status === "trialing";
        setCanViewMore(allowed);
        setChecked(true);
      })
      .catch(() => setChecked(true));
  }, []);

  const visibleJobs = expanded ? [...initialJobs, ...extraJobs] : initialJobs;
  const totalCount = initialJobs.length + extraJobs.length;

  return (
    <div className="space-y-4">
      <HubJobList jobs={visibleJobs} />
      {totalCount > 0 && !expanded && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div className="text-xs text-slate-600">
            Showing <strong className="text-slate-900">{initialJobs.length}</strong> of{" "}
            <strong className="text-slate-900">{totalCount}</strong> matching roles.{" "}
            {!canViewMore && checked && (
              <span>Sign in with an active trial or Pro plan to unlock additional openings.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!canViewMore && checked && (
              <Link
                href="/pricing"
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
              >
                Start Trial / Upgrade
              </Link>
            )}
            <button
              type="button"
              disabled={!canViewMore || extraJobs.length === 0}
              onClick={() => setExpanded(true)}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
            >
              {extraJobs.length > 0 ? `View More (${extraJobs.length} more)` : "View More"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
