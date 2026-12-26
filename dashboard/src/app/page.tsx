import { preload } from "react-dom";
import { Dashboard } from "@/components/dashboard";
import { PageSkeleton } from "@/components/skeletons";
import { configuredProviders } from "@/lib/agent/limits";
import { VIEWS, type View } from "@/lib/filters";
import { DATA_URL } from "@/lib/types";

export const dynamic = "force-dynamic"; // the skeleton follows ?view=, the providers this deployment's keys

/**
 * The shell and the view's skeleton, sent at once. The data is a separate download that starts with
 * the page's scripts (the preload), and the dashboard replaces the skeleton when it is in.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const v = (await searchParams).view;
  const view: View = typeof v === "string" && v in VIEWS ? (v as View) : "overview";
  preload(DATA_URL, { as: "fetch", crossOrigin: "anonymous" });
  return (
    <Dashboard providers={configuredProviders()}>
      <PageSkeleton view={view} title={VIEWS[view]} />
    </Dashboard>
  );
}
