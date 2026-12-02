import { NextResponse } from "next/server";

export async function GET() {
  const pubId = (process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID || "").replace(/^ca-/, "").trim();
  const body = pubId
    ? `google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`
    : "# Set NEXT_PUBLIC_ADSENSE_CLIENT_ID (e.g. ca-pub-XXXXXXXXXXXXXXXX) in environment variables\n";
  return new NextResponse(body, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
