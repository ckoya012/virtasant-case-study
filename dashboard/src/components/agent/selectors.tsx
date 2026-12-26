"use client";

import { ChevronDownIcon } from "lucide-react";
import { Fragment } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  EFFORTS,
  type Effort,
  HARNESSES,
  type HarnessId,
  MODELS,
  type ModelId,
  PROVIDERS,
  type ProviderId,
} from "@/lib/agent/catalog";

/** A provider or harness mark from models.dev (or thesvg for Pi), sized to the text. */
export function Logo({ src, label }: { src: string; label: string }) {
  return (
    // biome-ignore lint/performance/noImgElement: a 16px static SVG; next/image adds nothing here
    <img src={src} alt={label} width={16} height={16} className="size-4 shrink-0 rounded-[3px] dark:invert" />
  );
}

const trigger =
  "h-9 gap-2 rounded-lg border-input bg-card px-3 text-[14px] font-medium hover:border-foreground hover:bg-card";

/** Model Selector (AI Elements): the harness that runs the agent. */
export function HarnessSelector({ value, onChange }: { value: HarnessId; onChange: (v: HarnessId) => void }) {
  const current = HARNESSES.find((h) => h.id === value) ?? HARNESSES[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={trigger} aria-label={`Harness: ${current.name}`}>
          <Logo src={current.logo} label="" />
          {current.name}
          <ChevronDownIcon className="text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Harness</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as HarnessId)}>
            {HARNESSES.map((h) => (
              <DropdownMenuRadioItem key={h.id} value={h.id} className="items-start gap-2 py-2">
                <Logo src={h.logo} label="" />
                <span className="flex flex-col">
                  <span>{h.name}</span>
                  <span className="text-xs text-muted-foreground">{h.about}</span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Model Selector (AI Elements): the model, grouped by provider, each with its logo. */
export function ModelSelector({
  value,
  onChange,
  providers,
}: {
  value: ModelId;
  onChange: (v: ModelId) => void;
  /** Providers without a key on this deployment are listed but can't be picked. */
  providers: Record<ProviderId, boolean>;
}) {
  const current = MODELS.find((m) => m.id === value) ?? MODELS[0];
  const vendors = Object.keys(PROVIDERS) as ProviderId[];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={trigger} aria-label={`Model: ${current.name}`}>
          <Logo src={PROVIDERS[current.provider].logo} label="" />
          {current.name}
          <ChevronDownIcon className="text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as ModelId)}>
          {vendors.map((p, i) => (
            <Fragment key={p}>
              {i > 0 && <DropdownMenuSeparator />}
              <DropdownMenuGroup>
                <DropdownMenuLabel className="flex items-center gap-2">
                  <Logo src={PROVIDERS[p].logo} label="" />
                  {PROVIDERS[p].name}
                  {!providers[p] && <span className="ml-auto text-xs font-normal">Not configured</span>}
                </DropdownMenuLabel>
                {MODELS.filter((m) => m.provider === p).map((m) => (
                  <DropdownMenuRadioItem key={m.id} value={m.id} className="gap-2" disabled={!providers[p]}>
                    <span className="flex-1 whitespace-nowrap">{m.name}</span>
                    <span className="text-xs text-muted-foreground">{m.note}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuGroup>
            </Fragment>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Model Selector's second menu: how hard the model thinks. */
export function EffortSelector({ value, onChange }: { value: Effort; onChange: (v: Effort) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={trigger}>
          <span className="font-normal text-muted-foreground">Thinking</span>
          {EFFORTS[value]}
          <ChevronDownIcon className="text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-36">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Thinking</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as Effort)}>
            {(Object.keys(EFFORTS) as Effort[]).map((e) => (
              <DropdownMenuRadioItem key={e} value={e}>
                {EFFORTS[e]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
