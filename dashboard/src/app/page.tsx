import { Suspense } from "react";
import { Dashboard } from "@/components/dashboard";
import { PageSkeleton } from "@/components/skeletons";
import { configuredProviders } from "@/lib/agent/limits";
import { payload } from "@/lib/dataset";
import { VIEWS, type View } from "@/lib/filters";

export const dynamic = "force-dynamic"; // from the in-memory gold cache, never the static build

/**
 * The shell and the view's skeleton stream at once; the dashboard replaces them when gold has
 * loaded (seconds on a cold start, instant from the cache).
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const v = (await searchParams).view;
  const view: View = typeof v === "string" && v in VIEWS ? (v as View) : "overview";
  return (
    <Suspense fallback={<PageSkeleton view={view} title={VIEWS[view]} />}>
      <Live />
    </Suspense>
  );
}

async function Live() {
  return <Dashboard payload={await payload()} providers={configuredProviders()} />;
}
