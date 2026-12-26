/** Next runs this once, as the server starts: gold is loaded then, so the first visitor doesn't wait on Athena. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { packedDataset } = await import("./lib/dataset");
  // Not awaited: the server takes requests meanwhile. If it fails, the first request tries again.
  packedDataset().catch((err) => console.error("gold warm-up failed:", err));
}
