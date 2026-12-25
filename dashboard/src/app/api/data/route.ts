import { payload } from "@/lib/dataset";

export const dynamic = "force-dynamic";

/** The dashboard dataset (columnar JSON), for scripts and refreshing in place. */
export async function GET(request: Request) {
  const source = new URL(request.url).searchParams.get("source") === "sample" ? "sample" : "live";
  return Response.json(await payload(source), { headers: { "cache-control": "private, max-age=60" } });
}
