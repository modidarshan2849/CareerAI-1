import { NextRequest, NextResponse } from "next/server";
import { runPortfolioSync } from "@/lib/atsPortfolioHarvester";

export async function POST(req: NextRequest) {
  let body: { companiesLimit?: number; discoverFromJobs?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const result = await runPortfolioSync({
    companiesLimit: typeof body?.companiesLimit === "number" ? body.companiesLimit : 10,
    discoverFromJobs: body?.discoverFromJobs !== false,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export async function GET() {
  const result = await runPortfolioSync({ companiesLimit: 5, discoverFromJobs: false });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
