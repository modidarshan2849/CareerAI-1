import { getIndexNowKey } from "@/lib/indexNow";

export async function GET() {
  return new Response(getIndexNowKey(), {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
