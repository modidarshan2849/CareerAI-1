export function GET() {
  return new Response("google-site-verification: googlee81ae6e63e95b6da.html\n", {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600"
    }
  });
}
