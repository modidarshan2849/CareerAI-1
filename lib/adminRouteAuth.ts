import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import {
  isReadOnlyAdminAgentToken,
  READ_ONLY_ADMIN_AGENT_USER,
} from "@/lib/adminAgentAuth";

export const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
};

export type AdminAuthResult =
  | {
      ok: true;
      actor: "admin" | "agent";
      user: { id: string; email?: string | null };
    }
  | {
      ok: false;
      response: NextResponse;
    };

export function isAuthorizedAdmin(user: { id: string; email?: string | null }): boolean {
  const allowedIds = (process.env.ADMIN_USER_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedEmails = new Set(
    [
      "modi.darshan268@gmail.com",
      ...(process.env.ADMIN_EMAILS || "").split(","),
      ...(process.env.ADMIN_ALLOWED_EMAILS || "").split(","),
    ]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  if (allowedIds.includes(user.id)) return true;
  if (user.email && allowedEmails.has(user.email.toLowerCase())) return true;
  return false;
}

export async function authorizeAdminOrCron(
  req: Request,
  options?: { allowCronToken?: boolean; errorMessage?: string }
): Promise<AdminAuthResult> {
  const allowCronToken = options?.allowCronToken !== false;
  const authHeader = req.headers.get("authorization") || "";
  const bearerToken = authHeader.replace(/^Bearer\s+/i, "").trim();
  const headerAdminKey = (req.headers.get("x-admin-key") || "").trim();

  if (
    (bearerToken && isReadOnlyAdminAgentToken(bearerToken)) ||
    (headerAdminKey && isReadOnlyAdminAgentToken(headerAdminKey))
  ) {
    if (!allowCronToken) {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, error: "Forbidden: Agent token cannot perform this action." },
          { status: 403, headers: NO_STORE_HEADERS }
        ),
      };
    }
    return {
      ok: true,
      actor: "agent",
      user: { ...READ_ONLY_ADMIN_AGENT_USER },
    };
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  let authedUser: { id: string; email?: string | null } | null = null;

  if (bearerToken && supabaseUrl && anonKey) {
    try {
      const authClient = createClient(supabaseUrl, anonKey, {
        auth: { persistSession: false },
      });
      const { data: userData, error: userErr } = await authClient.auth.getUser(bearerToken);
      if (!userErr && userData?.user) {
        authedUser = userData.user;
      }
    } catch {}
  }

  if (!authedUser && supabaseUrl && anonKey) {
    try {
      const cookieStore = await cookies();
      const hasAuthCookie = cookieStore.getAll().some(
        (c) =>
          Boolean(c.value) &&
          (/^sb-[a-z0-9_-]+-auth-token(?:\.\d+)?$/i.test(c.name) ||
            c.name === "sb-access-token" ||
            c.name === "careerai_session")
      );
      if (hasAuthCookie) {
        const ssrClient = createServerClient(supabaseUrl, anonKey, {
          cookies: {
            getAll: () => cookieStore.getAll(),
            setAll: () => {},
          },
        });
        const { data: ssrUser } = await ssrClient.auth.getUser();
        if (ssrUser?.user) {
          authedUser = ssrUser.user;
        }
      }
    } catch {}
  }

  if (!authedUser) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: options?.errorMessage || "Unauthorized: Admin access required.",
        },
        { status: 401, headers: NO_STORE_HEADERS }
      ),
    };
  }

  if (!isAuthorizedAdmin(authedUser)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Forbidden: Admin access only." },
        { status: 403, headers: NO_STORE_HEADERS }
      ),
    };
  }

  return { ok: true, actor: "admin", user: authedUser };
}
