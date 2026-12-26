export const dynamic = "force-dynamic";

/** Load balancer health check: the server is up. Touches no data (a cold gold load takes seconds). */
export function GET() {
  return new Response("ok", { headers: { "cache-control": "no-store" } });
}
