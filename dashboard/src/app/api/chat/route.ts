import { existsSync } from "node:fs";
import { join } from "node:path";
import { createUIMessageStream, createUIMessageStreamResponse, type UIMessage } from "ai";
import {
  DEFAULT_EFFORT,
  DEFAULT_MODEL,
  EFFORTS,
  type Effort,
  HARNESSES,
  modelById,
} from "@/lib/agent/catalog";
import { conversationFor, ensureSnapshot } from "@/lib/agent/harness";
import { answer } from "@/lib/agent/stream";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * The data agent's chat endpoint (AI SDK UI message stream). The browser keeps the transcript for
 * display; the durable conversation behind the chat id keeps it for the model, so only the newest
 * user message is sent on.
 */
export async function POST(request: Request) {
  const body = (await request.json()) as {
    id: string;
    messages: UIMessage[];
    model?: string;
    effort?: string;
    harness?: string;
  };
  const model = modelById(body.model ?? DEFAULT_MODEL)?.id ?? DEFAULT_MODEL;
  const effort: Effort = body.effort && body.effort in EFFORTS ? (body.effort as Effort) : DEFAULT_EFFORT;
  if (body.harness && !HARNESSES.some((h) => h.id === body.harness)) {
    return Response.json({ error: `unknown harness ${body.harness}` }, { status: 400 });
  }
  const missing = missingCredential(modelById(model)?.provider ?? "anthropic");
  if (missing) return new Response(missing, { status: 503, headers: { "content-type": "text/plain" } });
  const last = body.messages.at(-1);
  const input =
    last?.role === "user" ? last.parts.map((p) => (p.type === "text" ? p.text : "")).join("") : "";
  if (!input.trim()) return Response.json({ error: "no question" }, { status: 400 });

  // The first question waits for a snapshot of the lake; later ones refresh it in the background.
  if (existsSync(join(process.cwd(), ".agent", "helias.duckdb"))) void ensureSnapshot();
  else await ensureSnapshot();

  const convo = await conversationFor(body.id);
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      writer.write({ type: "start", messageMetadata: { model, effort, harness: "pi-durable" } });
      await answer(convo, input, { model, effort, signal: request.signal }, (c) => writer.write(c));
      writer.write({ type: "finish" });
    },
    onError: (err) => (err instanceof Error ? err.message : String(err)),
  });
  return createUIMessageStreamResponse({ stream });
}

/** Why the chosen model can't be called on this deployment, or null when it can. */
function missingCredential(provider: "anthropic" | "openai"): string | null {
  if (provider === "openai") {
    return process.env.OPENAI_API_KEY
      ? null
      : "The data agent isn't configured here yet: this deployment has no OpenAI API key. Pick a Claude model, or add the key.";
  }
  const key = process.env.HELIAS_AGENT_ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY;
  const usable = (key && !key.startsWith("sk-ant-admin")) || existsAnt();
  return usable
    ? null
    : "The data agent isn't configured here yet: this deployment has no Claude API key. Pick an OpenAI model, or add the key.";
}

/** The ant CLI (a Claude Developer Platform login) is a workstation fallback; containers have none. */
function existsAnt(): boolean {
  const path = (process.env.PATH ?? "").split(":");
  return path.some((dir) => dir && existsSync(join(dir, "ant")));
}
