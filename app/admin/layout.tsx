import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";

export const dynamic = "force-dynamic";

const DEFAULT_ADMINS = ["modi.darshan268@gmail.com"];

function getAllowedAdmins(): Set<string> {
  const envList = (process.env.ADMIN_ALLOWED_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_ADMINS, ...envList]);
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (url && anon) {
    try {
      const cs = await cookies();
      const ac = createServerClient(url, anon, {
        cookies: { getAll: () => cs.getAll(), setAll: () => {} },
      });
      const {
        data: { user },
      } = await ac.auth.getUser();
      const email = (user?.email || "").toLowerCase();
      if (!user || !getAllowedAdmins().has(email)) {
        redirect("/login?next=/admin");
      }
    } catch (e: any) {
      if (e?.digest?.startsWith("NEXT_REDIRECT")) throw e;
      redirect("/login?next=/admin");
    }
  }
  return <>{children}</>;
}
