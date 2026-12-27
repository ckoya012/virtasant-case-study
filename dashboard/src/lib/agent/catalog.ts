/**
 * The harnesses and models the data agent can run on: what the chat's selectors offer and what
 * the chat route accepts. Names, providers and logos follow models.dev (logos copied from
 * https://models.dev/logos/{provider}.svg into public/logos/; Pi's from thesvg). The dashboard's
 * channel and vendor logos share that folder (lib/brands.ts).
 */
export const HARNESSES = [
  {
    id: "pi-durable",
    name: "Pi Durable",
    logo: "/logos/pi.svg",
    about: "Earendil's durable agent harness: every turn and tool call committed before it is shown",
  },
] as const;
export type HarnessId = (typeof HARNESSES)[number]["id"];

export const PROVIDERS = {
  anthropic: { name: "Anthropic", logo: "/logos/anthropic.svg" },
  openai: { name: "OpenAI", logo: "/logos/openai.svg" },
} as const;
export type ProviderId = keyof typeof PROVIDERS;

export const MODELS = [
  {
    id: "claude-opus-5-5",
    provider: "anthropic",
    name: "Claude Opus 5.5",
    note: "Default · careful analyst",
  },
  { id: "claude-opus-5-6", provider: "anthropic", name: "Claude Opus 5.6", note: "Newest Opus" },
  { id: "claude-sonnet-5-6", provider: "anthropic", name: "Claude Sonnet 5.6", note: "Faster" },
  { id: "claude-haiku-5-5", provider: "anthropic", name: "Claude Haiku 5.5", note: "Fastest" },
  { id: "gpt-6.3-astra", provider: "openai", name: "GPT-6.3 Astra", note: "OpenAI's most capable" },
  { id: "gpt-6.2-sol", provider: "openai", name: "GPT-6.2 Sol", note: "Balanced" },
  { id: "gpt-5.5", provider: "openai", name: "GPT-5.5", note: "Previous flagship" },
  { id: "gpt-6-luna", provider: "openai", name: "GPT-6 Luna", note: "Fastest" },
] as const satisfies readonly { id: string; provider: ProviderId; name: string; note: string }[];
export type ModelId = (typeof MODELS)[number]["id"];
export const DEFAULT_MODEL: ModelId = "claude-opus-5-5";

export const EFFORTS = { low: "Low", medium: "Medium", high: "High" } as const;
export type Effort = keyof typeof EFFORTS;
export const DEFAULT_EFFORT: Effort = "low";

export const modelById = (id: string) => MODELS.find((m) => m.id === id);

/** What a finished helias tool call reports, for the tool views and the citations. */
export interface ToolDetails {
  cite?: number;
  kind: "sql" | "search" | "docs" | "schema" | "tables";
  title: string;
  sql?: string;
  purpose?: string;
  columns?: string[];
  rows?: (string | number | boolean | null)[][];
  rowCount?: number;
  truncated?: boolean;
  ms?: number;
  tables?: string[];
  passages?: { id: string; heading: string; text: string }[];
  matches?: { col: string; value: string; spend_usd: number | null }[];
  error?: string;
}
