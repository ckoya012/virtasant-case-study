import { MoveHorizontal, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** One band of the page: a heading, one sentence, then the picture. */
export function Section({ id, title, lede, tone = "white", children }: { id: string; title: string; lede?: string; tone?: "white" | "paper" | "ink"; children: ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn("py-24 md:py-32", tone === "paper" && "bg-hm-paper", tone === "ink" && "bg-hm-ink text-white")}
    >
      <div className="wrap">
        <h2 id={`${id}-title`} className="display text-4xl md:text-6xl">
          {title}
        </h2>
        {lede && <p className={cn("mt-4 max-w-3xl text-lg md:text-xl", tone !== "ink" && "text-hm-ink")}>{lede}</p>}
        <div className="mt-12 md:mt-16">{children}</div>
      </div>
    </section>
  );
}

/** The one mark that means "you can click this". */
export function Tap({ className }: { className?: string }) {
  return (
    <span className={cn("grid size-7 shrink-0 place-items-center rounded-full bg-hm-red text-white", className)} aria-hidden>
      <Plus className="size-4" strokeWidth={2.5} />
    </span>
  );
}

/** Under 1300px the wide diagrams scroll sideways; say so. */
export function Swipe() {
  return (
    <p className="no-print mt-3 flex items-center gap-2 text-base min-[1300px]:hidden">
      <MoveHorizontal className="size-5 text-hm-red" aria-hidden /> Swipe sideways to see it all
    </p>
  );
}

/** Plain rows under one set of headings. Used wherever the page compares things. */
export function Rows({ head, rows, className }: { head: string[]; rows: ReactNode[][]; className?: string }) {
  const cols = head.length === 3 ? "md:grid-cols-[1fr_1.1fr_1.3fr]" : "md:grid-cols-2";
  return (
    <div role="table">
      <div role="row" className={cn("hidden gap-x-8 px-6 pb-3 text-[15px] md:grid", cols)}>
        {head.map((h) => (
          <span key={h} role="columnheader">
            {h}
          </span>
        ))}
      </div>
      <div role="rowgroup" className="space-y-1.5">
        {rows.map((r, i) => (
          <div key={i} role="row" className={cn("grid items-center gap-x-8 gap-y-1 rounded-2xl px-6 py-4 md:min-h-[4.5rem]", cols, className)}>
            {r.map((c, j) => (
              <span key={head[j]} role="cell" className={j ? undefined : "text-xl font-semibold tracking-tight"}>
                {j > 0 && head.length === 3 && <span className="font-medium md:hidden">{head[j]}: </span>}
                {c}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A screenshot that opens full size. The title is part of the button, so all of it is clickable. */
export function Shot({ src, alt, title, className, imgClassName }: { src: string; alt: string; title?: ReactNode; className?: string; imgClassName: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" aria-label={`Enlarge: ${alt}`} className="press group block w-full text-left">
          {title && <span className="mb-4 flex items-center gap-3 text-2xl font-semibold leading-tight tracking-tight group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">{title}</span>}
          <span className={cn("relative block overflow-hidden rounded-2xl bg-white", className)}>
            <img src={src} alt="" className={cn("w-full", imgClassName)} />
            <Tap className="absolute bottom-3 right-3" />
          </span>
        </button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="max-w-[min(1500px,94vw)] rounded-2xl p-3 sm:max-w-[min(1500px,94vw)]">
        <DialogTitle className="sr-only">{alt}</DialogTitle>
        <img src={src} alt={alt} className="max-h-[88vh] w-full rounded-lg object-contain" />
      </DialogContent>
    </Dialog>
  );
}
