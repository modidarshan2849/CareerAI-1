import { NextRequest, NextResponse } from "next/server";
import { executeFullAppHeal } from "@/lib/autoHealEngine";
import { authorizeAdminOrCron, NO_STORE_HEADERS } from "@/lib/adminRouteAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await authorizeAdminOrCron(req, {
    allowCronToken: true,
    errorMessage: "Unauthorized: Admin session or cron token required.",
  });
  if (!auth.ok) return auth.response;

  const result = await executeFullAppHeal({ triggerSource: "api_get" });
  return NextResponse.json(result, {
    status: result.ok ? 200 : 500,
    headers: NO_STORE_HEADERS,
  });
}

export async function POST(req: NextRequest) {
  const auth = await authorizeAdminOrCron(req, {
    allowCronToken: true,
    errorMessage: "Unauthorized: Admin session or cron token required.",
  });
  if (!auth.ok) return auth.response;

  const result = await executeFullAppHeal({ triggerSource: "admin_button" });
  return NextResponse.json(result, {
    status: result.ok ? 200 : 500,
    headers: NO_STORE_HEADERS,
  });
}
