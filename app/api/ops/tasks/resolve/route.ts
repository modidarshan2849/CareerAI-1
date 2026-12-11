import { NextResponse } from "next/server";
import { markTaskGreenAndLearn } from "@/lib/opsTasksEngine";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const taskId = String(body?.taskId || "").trim();
    if (!taskId) {
      return NextResponse.json({ ok: false, error: "taskId is required" }, { status: 400 });
    }
    const result = await markTaskGreenAndLearn({
      taskId,
      note: typeof body?.note === "string" ? body.note : undefined,
      runHeal: Boolean(body?.runHeal),
    });
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Failed to mark green" }, { status: 500 });
  }
}
