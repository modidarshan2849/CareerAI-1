/**
 * Constant-time token comparison safe for both Node.js and Cloudflare Workers Edge runtime.
 */
export function safeTokenMatch(provided: string, expected: string): boolean {
  const a = (provided || "").trim();
  const b = (expected || "").trim();
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Returns true if the supplied Bearer token matches CRON_SECRET or ADMIN_SECRET.
 * Intended strictly for read-only GET telemetry routes used by autonomous agents.
 */
export function isReadOnlyAdminAgentToken(token: string): boolean {
  const clean = (token || "").trim();
  if (!clean) return false;
  const secrets = [process.env.CRON_SECRET, process.env.ADMIN_SECRET]
    .map((v) => (v || "").trim())
    .filter(Boolean);
  return secrets.some((secret) => safeTokenMatch(clean, secret));
}

export const READ_ONLY_ADMIN_AGENT_USER = {
  id: "careerai-readonly-agent",
  email: "modi.darshan268@gmail.com",
} as const;
