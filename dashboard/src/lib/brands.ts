/**
 * Provider and vendor logos, shown before their names everywhere: charts (legends, category axes,
 * tooltips) and the page (tables, lists, filters). Channels are where the spend was bought; vendors
 * make the model. Files live in public/logos/: OpenAI and Anthropic from models.dev, the rest from
 * thesvg (`npx @thesvg/cli add <slug>`). Bedrock and the Amazon vendor use the AWS mark, Vertex the
 * Google Cloud mark, the Google vendor the Google "G".
 */
import { CHANNEL } from "./format";

const LOGO = {
  openai: "/logos/openai.svg",
  anthropic: "/logos/anthropic.svg",
  aiStudio: "/logos/ai-studio-google.svg",
  aws: "/logos/aws.svg",
  azure: "/logos/microsoft-azure.svg",
  googleCloud: "/logos/google-cloud.svg",
  google: "/logos/google.svg",
} as const;

/** By channel id (`openai`, `bedrock`, …). */
export const CHANNEL_LOGO: Record<string, string> = {
  openai: LOGO.openai,
  anthropic: LOGO.anthropic,
  gemini: LOGO.aiStudio,
  bedrock: LOGO.aws,
  "azure-openai": LOGO.azure,
  vertex: LOGO.googleCloud,
};

/** Model vendors (gold `model_vendor`): their display name and mark. */
export const VENDOR: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  amazon: "Amazon",
  google: "Google",
  meta: "Meta",
  mistral: "Mistral",
};
export const vendorLabel = (v: string) => VENDOR[v] ?? v;
const VENDOR_LOGO: Record<string, string> = {
  openai: LOGO.openai,
  anthropic: LOGO.anthropic,
  amazon: LOGO.aws,
  google: LOGO.google,
};

// Charts name series and categories by display label, so look up by label as well as by id.
const BY_NAME = new Map<string, string>([
  ...Object.entries(VENDOR_LOGO),
  ...Object.entries(VENDOR_LOGO).map(([v, src]) => [vendorLabel(v), src] as const),
  ...Object.entries(CHANNEL_LOGO),
  ...Object.entries(CHANNEL_LOGO).map(([c, src]) => [CHANNEL[c] ?? c, src] as const),
]);

/** Collector feeds (`openai_costs`, `aws_cur`, `gcp_billing`, …) by provider prefix. */
const SOURCE_LOGO: Record<string, string> = {
  openai: LOGO.openai,
  anthropic: LOGO.anthropic,
  aws: LOGO.aws,
  gcp: LOGO.googleCloud,
  azure: LOGO.azure,
};
export const sourceLogo = (source: string): string | undefined => SOURCE_LOGO[source.split("_")[0] ?? ""];

/** The logo for a channel or vendor, by id or display name; undefined for anything else. */
export const logoFor = (name: string): string | undefined => BY_NAME.get(name);

/** Escapes text for an HTML string (series names in tooltips). */
export const escapeHtml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/** An inline logo for HTML strings (chart tooltips), or "" when the name has none. */
export const logoHtml = (name: string): string => {
  const src = logoFor(name);
  return src
    ? `<img src="${src}" alt="" width="14" height="14" style="display:inline-block;vertical-align:-2px;margin-right:5px">`
    : "";
};
