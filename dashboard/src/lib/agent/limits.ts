import "server-only";

import { existsSync } from "node:fs";
import { join } from "node:path";

/** Which model providers this deployment can call (keys from Secrets Manager on ECS; the ant CLI login on a workstation). */
export function configuredProviders(): { anthropic: boolean; openai: boolean } {
  const key = process.env.HELIAS_AGENT_ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY;
  const path = (process.env.PATH ?? "").split(":");
  return {
    anthropic:
      Boolean(key && !key.startsWith("sk-ant-admin")) ||
      // Keyless: workload identity federation from the ECS task role (harness.ts keepIdentityToken).
      Boolean(process.env.ANTHROPIC_FEDERATION_RULE_ID && process.env.ANTHROPIC_IDENTITY_TOKEN_FILE) ||
      path.some((d) => d && existsSync(join(d, "ant"))),
    openai: Boolean(process.env.OPENAI_API_KEY),
  };
}

/**
 * The chat runs on keys anyone with the demo link can reach: these bound what a visitor (and
 * everyone together) can spend, on top of the providers' own hard caps on the keys. In memory,
 * which is right for the single task the dashboard runs as.
 */
export const LIMITS = { perVisitorPerHour: 20, perDay: 200, maxQuestionChars: 2000 } as const;

const visitors = new Map<string, number[]>(); // visitor -> question times (ms) in the last hour
let day = { date: "", count: 0 };

/** The visitor behind a request: CloudFront and the load balancer put the client first in X-Forwarded-For. */
export function visitorOf(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

/** Count a question, or say why it is refused. */
export function admit(visitor: string, now = Date.now()): string | null {
  const today = new Date(now).toISOString().slice(0, 10);
  if (day.date !== today) day = { date: today, count: 0 };
  if (day.count >= LIMITS.perDay) {
    return "The data agent has answered its daily quota of questions on this demo. Try again tomorrow.";
  }
  const recent = (visitors.get(visitor) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= LIMITS.perVisitorPerHour) {
    const wait = Math.ceil((3_600_000 - (now - (recent[0] ?? now))) / 60_000);
    return `You've asked ${LIMITS.perVisitorPerHour} questions in the last hour. Try again in ${wait} minute${wait === 1 ? "" : "s"}.`;
  }
  recent.push(now);
  visitors.set(visitor, recent);
  day.count += 1;
  if (visitors.size > 5000) visitors.clear(); // bounded memory: forget everyone rather than grow
  return null;
}

/** For tests: start from nothing. */
export function resetLimits(): void {
  visitors.clear();
  day = { date: "", count: 0 };
}
