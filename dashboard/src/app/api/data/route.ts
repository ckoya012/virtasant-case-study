import { payload, readSource } from "@/lib/dataset";

export const dynamic = "force-dynamic";

/** The dashboard dataset (columnar JSON), for scripts and refreshing in place. */
export async function GET(request: Request) {
  const source = readSource(new URL(request.url).searchParams.get("source"));
  return Response.json(await payload(source), { headers: { "cache-control": "private, max-age=60" } });
}
