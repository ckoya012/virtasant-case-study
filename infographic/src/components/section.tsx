import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One full-width band of the page: a red index, a big title, an optional one-line lede. */
export function Section({
  id,
  index,
  title,
  lede,
  tone = "white",
  children,
}: {
  id: string;
  index: string;
  title: string;
  lede?: ReactNode;
  tone?: "white" | "paper" | "ink";
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn(
        "border-b border-border py-20",
        tone === "paper" && "bg-hm-paper",
        tone === "ink" && "bg-hm-ink text-white",
      )}
    >
      <div className="mx-auto max-w-[1280px] px-6">
        <div className="mb-10 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="font-mono text-xs font-semibold tracking-[0.2em] text-hm-red">{index}</p>
            <h2 id={`${id}-title`} className="mt-2 text-4xl font-bold tracking-tight md:text-5xl">
              {title}
            </h2>
          </div>
          {lede && (
            <p className={cn("max-w-md text-base", tone === "ink" ? "text-white/70" : "text-muted-foreground")}>{lede}</p>
          )}
        </div>
        {children}
      </div>
    </section>
  );
}

export function Chip({ children, tone = "plain", className }: { children: ReactNode; tone?: "plain" | "red" | "ink"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap border px-2 py-0.5 font-mono text-[11px]",
        tone === "plain" && "border-border bg-white text-hm-ink",
        tone === "red" && "border-hm-red bg-hm-red text-white",
        tone === "ink" && "border-hm-ink bg-hm-ink text-white",
        className,
      )}
    >
      {children}
    </span>
  );
}
