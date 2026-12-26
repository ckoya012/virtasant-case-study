import { Skeleton } from "@/components/ui/skeleton";

/**
 * The one loading state: shown while the server reads gold on a cold start (several seconds).
 * It is the dashboard's own shape (sidebar, title, toolbar, figure strip, a chart card), so the
 * real page replaces it without anything moving; no spinners anywhere else.
 */
const bar = "motion-reduce:animate-none";

export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className="min-h-dvh lg:grid lg:grid-cols-[240px_1fr]"
    >
      <aside className="hidden border-r border-border/70 bg-sidebar lg:flex lg:h-dvh lg:flex-col">
        <div className="flex items-center gap-2.5 px-5 pb-6 pt-5">
          <Skeleton className={`size-7 rounded-lg ${bar}`} />
          <Skeleton className={`h-3.5 w-28 ${bar}`} />
        </div>
        <div className="flex flex-col gap-3 px-5">
          {[24, 32, 28, 30, 22, 20, 30, 18, 26, 20, 26, 22].map((w, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
            <Skeleton key={i} className={`h-3 ${bar}`} style={{ width: `${w * 4}px` }} />
          ))}
        </div>
      </aside>
      <div className="min-w-0">
        <header className="px-6 pb-4 pt-6">
          <Skeleton className={`h-8 w-44 ${bar}`} />
        </header>
        <div className="flex flex-wrap items-center gap-2 border-b border-black/[0.06] px-6 py-2.5">
          <Skeleton className={`h-8 w-64 rounded-lg ${bar}`} />
          <Skeleton className={`h-8 w-44 rounded-lg ${bar}`} />
          <Skeleton className={`h-8 w-56 rounded-lg ${bar}`} />
          <Skeleton className={`h-8 w-24 rounded-lg ${bar}`} />
        </div>
        <main className="space-y-4 px-6 pb-16 pt-5">
          <div className="flex flex-wrap gap-px overflow-hidden rounded-xl border border-border/80 bg-border/80">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex min-w-0 flex-[1_1_11rem] flex-col gap-2 bg-card px-5 py-4">
                <Skeleton className={`h-3 w-24 ${bar}`} />
                <Skeleton className={`h-7 w-28 ${bar}`} />
                <Skeleton className={`h-3 w-20 ${bar}`} />
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-border/80 bg-card px-5 py-5">
            <Skeleton className={`mb-6 h-4 w-36 ${bar}`} />
            <Skeleton className={`h-[320px] w-full rounded-lg ${bar}`} />
          </div>
        </main>
      </div>
    </div>
  );
}
