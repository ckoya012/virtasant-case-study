import { Box, Check, Code, Database, Grid3x3, History, Layers, Lock, Plug, Receipt, Split, Tag } from "lucide-react";
import { Section } from "@/components/section";
import { DECISIONS, NOT_YET } from "@/data/content";

const ICONS = { receipt: Receipt, plug: Plug, database: Database, layers: Layers, grid: Grid3x3, split: Split, box: Box, history: History, tag: Tag, check: Check, lock: Lock, code: Code };

export function Decisions() {
  return (
    <Section id="decisions" index="10 · DECISIONS" title="Chose, over, because">
      <div className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {DECISIONS.map((d) => {
          const Icon = ICONS[d.icon as keyof typeof ICONS];
          return (
            <article key={d.chose} className="group flex flex-col bg-white p-5 transition-colors hover:bg-hm-ink hover:text-white">
              <Icon className="size-7 text-hm-red" aria-hidden />
              <h3 className="mt-4 text-lg font-semibold leading-snug">{d.chose}</h3>
              <p className="mt-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground group-hover:text-white/60">over {d.over}</p>
              <p className="mt-4 text-sm text-muted-foreground group-hover:text-white/80">{d.why}</p>
            </article>
          );
        })}
      </div>
      <div className="mt-8 flex flex-wrap items-center gap-2">
        <span className="mr-2 font-mono text-[11px] uppercase tracking-widest text-hm-red">Not yet</span>
        {NOT_YET.map((n) => (
          <span key={n} className="border border-dashed border-hm-stone px-3 py-1.5 text-sm">
            {n}
          </span>
        ))}
      </div>
    </Section>
  );
}
