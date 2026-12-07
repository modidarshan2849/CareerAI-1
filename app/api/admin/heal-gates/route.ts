import { NextResponse } from "next/server";
import { executeFullAppHeal } from "@/lib/autoHealEngine";

export const dynamic = "force-dynamic";

export async function GET() {
  const result = await executeFullAppHeal({ triggerSource: "api_get" });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export async function POST() {
  const result = await executeFullAppHeal({ triggerSource: "admin_button" });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
