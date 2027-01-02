import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import {
  READ_ONLY_ADMIN_AGENT_USER,
  safeTokenMatch,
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

async function readRuntimeEnv(key: string): Promise<string> {
  const fromProcess = String(process.env[key] || "").trim();
  if (fromProcess) return fromProcess;
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const fromCf = String(((getCloudflareContext({ async: false })?.env as any) || {})[key] || "").trim();
    if (fromCf) return fromCf;
  } catch {}
  try {
    const fromGlobal = String((((globalThis as any)?.__env) || {})[key] || "").trim();
    if (fromGlobal) return fromGlobal;
  } catch {}
  return "";
}

async function matchesCronOrAdminSecret(token: string): Promise<boolean> {
  const clean = (token || "").trim();
  if (!clean) return false;
  const [cronSecret, adminSecret] = await Promise.all([
    readRuntimeEnv("CRON_SECRET"),
    readRuntimeEnv("ADMIN_SECRET"),
  ]);
  const secrets = [cronSecret, adminSecret].filter(Boolean);
  return secrets.some((secret) => safeTokenMatch(clean, secret));
}

export async function isAuthorizedAdmin(user: { id: string; email?: string | null }): Promise<boolean> {
  const [idsRaw, emailsRaw, altEmailsRaw] = await Promise.all([
    readRuntimeEnv("ADMIN_USER_IDS"),
    readRuntimeEnv("ADMIN_EMAILS"),
    readRuntimeEnv("ADMIN_ALLOWED_EMAILS"),
  ]);
  const allowedIds = idsRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedEmails = new Set(
    [
      "modi.darshan268@gmail.com",
      ...emailsRaw.split(","),
      ...altEmailsRaw.split(","),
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
  options?: {
    allowCronToken?: boolean;
    errorMessage?: string;
    forbiddenAgentMessage?: string;
  }
): Promise<AdminAuthResult> {
  const allowCronToken = options?.allowCronToken !== false;
  const authHeader = req.headers.get("authorization") || "";
  const bearerToken = authHeader.replace(/^Bearer\s+/i, "").trim();
  const headerAdminKey = (req.headers.get("x-admin-key") || "").trim();

  const agentTokenMatch =
    (bearerToken && (await matchesCronOrAdminSecret(bearerToken))) ||
    (headerAdminKey && (await matchesCronOrAdminSecret(headerAdminKey)));

  if (agentTokenMatch) {
    if (!allowCronToken) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            ok: false,
            error:
              options?.forbiddenAgentMessage ||
              "Forbidden: Agent token cannot perform this action.",
          },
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

  const supabaseUrl =
    (await readRuntimeEnv("SUPABASE_URL")) ||
    (await readRuntimeEnv("NEXT_PUBLIC_SUPABASE_URL"));
  const anonKey = await readRuntimeEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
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

  if (!(await isAuthorizedAdmin(authedUser))) {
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
