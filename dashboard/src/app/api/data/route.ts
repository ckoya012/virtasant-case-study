import { payload } from "@/lib/dataset";

export const dynamic = "force-dynamic";

/** The dashboard dataset (columnar JSON), for scripts and refreshing in place. */
export async function GET() {
  return Response.json(await payload(), { headers: { "cache-control": "private, max-age=60" } });
}
