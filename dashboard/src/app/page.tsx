import { Dashboard } from "@/components/dashboard";
import { payload } from "@/lib/dataset";

export const dynamic = "force-dynamic"; // from the in-memory gold cache, never the static build

export default async function Page() {
  return <Dashboard payload={await payload()} />;
}
