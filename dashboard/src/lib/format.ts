const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** $1.2k, $3.40, $0.0041: enough precision to show real but tiny spend. */
export function usd(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a < 5e-7) return "$0"; // below a micro-dollar: rounding noise, not spend
  const sign = v < 0 ? "−" : "";
  if (a >= 1000) return `${sign}$${compact.format(a)}`;
  if (a >= 1) return `${sign}$${a.toFixed(2)}`;
  if (a >= 0.01) return `${sign}$${a.toFixed(3)}`;
  return `${sign}$${a.toPrecision(2)}`;
}
/** A dollar axis tick, without trailing zeros: $600 (not $600.00), $1.5, $0.05. */
export function usdTick(v: number): string {
  const a = Math.abs(v);
  if (a >= 1000 || (a > 0 && a < 0.01)) return usd(v);
  return `${v < 0 ? "−" : ""}$${Number(a.toFixed(2))}`;
}
export const signedUsd = (v: number) => (v > 0 ? `+${usd(v)}` : usd(v));
export function num(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return Math.abs(v) >= 1000 ? compact.format(v) : v.toFixed(Number.isInteger(v) ? 0 : 1);
}
export function pct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const floor = 10 ** -digits; // smallest share the digits can show, in percent
  if (v !== 0 && Math.abs(v * 100) < floor) return `${v < 0 ? ">-" : "<"}${floor}%`;
  return `${(v * 100).toFixed(digits)}%`;
}
export function signedPct(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v)
    ? "—"
    : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(1)}%`;
}
/** $ per 1M tokens. */
export function perM(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  if (v === 0) return "$0";
  return `$${v >= 10 ? v.toFixed(1) : v.toFixed(v >= 1 ? 2 : 3)}`;
}
export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 90) return `${Math.round(s)}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 172_800) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}
/** A timestamp in the browser's own locale and time zone, e.g. "Dec 25, 6:09 PM EST". Client
 * only: the server would render its own zone (call it after useNow() is non-null). */
export function localTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}
/** localTime split for a tight layout: the clock ("6:09 PM") and the day with its zone ("Dec 25, EST"). */
export function localClock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
export function localDayZone(iso: string): string {
  const d = new Date(iso);
  const zone = d.toLocaleTimeString(undefined, { timeZoneName: "short" }).split(" ").at(-1) ?? "";
  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${zone}`;
}
// Kept, because making a formatter costs far more than using one, and a year of days uses it 365 times.
const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
/** A calendar day ("2026-12-17") as "Dec 17, 2026"; days are UTC in the lake. */
export const dayLabel = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`));
export const monthLabel = (m: string) => MONTH.format(new Date(`${m.slice(0, 7)}-01T00:00:00Z`));

/** A time bucket's name, in full for a tooltip: "Nov 27, 2026", "Week of Nov 23, 2026" or "Nov 2026". */
export const bucketLabel = (d: string, grain: "day" | "week" | "month") =>
  grain === "month" ? monthLabel(d) : grain === "week" ? `Week of ${dayLabel(d)}` : dayLabel(d);
/** The same name cut short for an axis: "Nov 27", "Nov 23", "Nov 2026". */
export const bucketTick = (label: string) => label.replace(/^Week of /, "").replace(/, \d{4}$/, "");

export const CHANNEL: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini (AI Studio)",
  bedrock: "AWS Bedrock",
  "azure-openai": "Azure OpenAI",
  vertex: "GCP Vertex AI",
};
export const channelLabel = (c: string) => CHANNEL[c] ?? c;

/** How a cost line was tied to an owner (the attribution rungs), in plain words. */
export const ATTRIBUTION_LABEL: Record<string, string> = {
  "api-key": "API key",
  "resource-tag": "Resource tag",
  "resource-name": "Resource name",
  "request-label": "Request label",
  "principal-tag": "Principal tag",
  "resource-id": "App's own resource",
  "app-project": "App project",
  "team-scope": "Team only",
  unattributed: "No owner",
};
