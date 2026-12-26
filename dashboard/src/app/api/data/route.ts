import { packedDataset } from "@/lib/dataset";

export const dynamic = "force-dynamic";

/**
 * The dashboard dataset (lib/parts.ts) as a gzip file, compressed once per gold load. The reader
 * unpacks it: Next drops a route's Content-Encoding header, so it can't be declared as one. 304 when
 * the browser already has this version.
 */
export async function GET(req: Request) {
  try {
    const { etag, gzip } = await packedDataset();
    const headers = {
      etag,
      "cache-control": "private, no-cache", // kept by the browser, checked on every load
      "content-type": "application/gzip",
    };
    // A proxy may mark the tag weak: W/"…" still names this version.
    if (req.headers.get("if-none-match")?.includes(etag)) return new Response(null, { status: 304, headers });
    return new Response(new Uint8Array(gzip), { headers });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
