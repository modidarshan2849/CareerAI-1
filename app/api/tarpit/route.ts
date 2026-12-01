import { NextResponse } from "next/server";

export async function GET() {
  await new Promise((resolve) => setTimeout(resolve, 1500));
  return NextResponse.json(
    { error: "Automated scraping is prohibited. Access rate-limited." },
    { status: 429, headers: { "Retry-After": "3600" } }
  );
}

