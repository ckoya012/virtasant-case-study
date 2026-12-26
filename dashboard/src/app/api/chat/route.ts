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
import { admit, configuredProviders, LIMITS, visitorOf } from "@/lib/agent/limits";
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
  const provider = modelById(model)?.provider ?? "anthropic";
  if (!configuredProviders()[provider]) {
    return text(
      503,
      `The data agent isn't configured for ${provider === "openai" ? "OpenAI" : "Claude"} models here. Pick another model.`,
    );
  }
  const last = body.messages.at(-1);
  const input =
    last?.role === "user" ? last.parts.map((p) => (p.type === "text" ? p.text : "")).join("") : "";
  if (!input.trim()) return Response.json({ error: "no question" }, { status: 400 });
  if (input.length > LIMITS.maxQuestionChars) {
    return text(413, `Keep questions under ${LIMITS.maxQuestionChars} characters.`);
  }
  const refused = admit(visitorOf(request));
  if (refused) return text(429, refused);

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

const text = (status: number, message: string) =>
  new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
