import { Dashboard } from "@/components/dashboard";
import { payload } from "@/lib/dataset";

export const dynamic = "force-dynamic"; // from the in-memory gold cache, never the static build

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const source = (await searchParams).source === "sample" ? "sample" : "live";
  return <Dashboard key={source} payload={await payload(source)} />;
}
