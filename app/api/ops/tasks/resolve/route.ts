import { NextResponse } from "next/server";
import { markTaskGreenAndLearn } from "@/lib/opsTasksEngine";
import { authorizeAdminOrCron, NO_STORE_HEADERS } from "@/lib/adminRouteAuth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = await authorizeAdminOrCron(req, {
    allowCronToken: false,
    errorMessage: "Unauthorized: Admin session required.",
    forbiddenAgentMessage: "Forbidden: Agent token cannot resolve ops tasks.",
  });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => ({}));
    const taskId = String(body?.taskId || "").trim();
    if (!taskId) {
      return NextResponse.json(
        { ok: false, error: "taskId is required" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const result = await markTaskGreenAndLearn({
      taskId,
      note: typeof body?.note === "string" ? body.note : undefined,
      runHeal: Boolean(body?.runHeal),
    });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to mark green" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
