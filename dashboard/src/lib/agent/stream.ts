import "server-only";

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { AssistantMessage, ToolResultMessage } from "@earendil-works/pi-ai";
import type { Conversation, EntryRecord } from "@earendil-works/pi-durable";
import type { UIMessageChunk } from "ai";
import { type Effort, modelById } from "./catalog";
import { resetCitations } from "./harness";

type Write = (chunk: UIMessageChunk) => void;
type Block = AssistantMessage["content"][number];
type View = { entries: readonly EntryRecord[]; docs: Readonly<Record<string, unknown>> };

/**
 * One answer, as AI SDK UI message chunks. Pi Durable commits everything before it is shown, and a
 * watch of the conversation sees each commit: the throttled partial of the answer being generated
 * (pi.live), then the committed assistant entry (its text and tool calls), then each tool result.
 * Text is sent as deltas against what was already sent, so the partial and the entry that
 * replaces it never repeat a word.
 */
export async function answer(
  convo: Conversation,
  input: string,
  options: { model: string; effort: Effort; signal: AbortSignal },
  write: Write,
): Promise<void> {
  const ctx = BACKGROUND_CONTEXT;
  const model = modelById(options.model);
  if (!model) throw new Error(`unknown model ${options.model}`);
  await convo.configure(
    { model: { provider: model.provider, modelId: model.id }, thinkingLevel: options.effort, maxTurns: 12 },
    ctx,
  );
  resetCitations(String(convo.id));

  const watch = await convo.watch(ctx);
  const seen = new Set(watch.value.entries.map((e) => e.id)); // history before this answer
  const sent = new Map<string, string>(); // text or reasoning block key -> text sent so far
  const open = new Set<string>(); // blocks started and not ended
  const toolsStarted = new Set<string>();
  const toolsReady = new Set<string>();
  const drafts = new Map<string, string>();
  let turn = 0; // assistant entries committed during this answer
  let last: View = watch.value as View;

  const flush = (kind: "text" | "reasoning", key: string, full: string) => {
    const id = `${kind}-${key}`;
    let before = sent.get(id);
    if (before === undefined) {
      if (!full) return;
      write({ type: `${kind}-start`, id } as UIMessageChunk);
      open.add(id);
      before = "";
    }
    if (full.length > before.length && full.startsWith(before)) {
      write({ type: `${kind}-delta`, id, delta: full.slice(before.length) } as UIMessageChunk);
      sent.set(id, full);
    } else sent.set(id, before);
  };
  const close = (prefix: string) => {
    for (const id of [...open]) {
      if (!id.includes(`-${prefix}:`)) continue;
      write({ type: id.startsWith("text") ? "text-end" : "reasoning-end", id } as UIMessageChunk);
      open.delete(id);
    }
  };
  // One step per model turn: opened at the turn's first streamed block, closed when the next turn
  // starts (its tool results arrive in between), so the client matches every tool part.
  let stepOf = -1;
  const step = (t: number) => {
    if (stepOf === t) return;
    if (stepOf >= 0) write({ type: "finish-step" });
    write({ type: "start-step" });
    stepOf = t;
  };
  const blocks = (content: readonly Block[], t: number, final: boolean) => {
    if (content.length) step(t);
    content.forEach((b, i) => {
      const key = `${t}:${i}`;
      if (b.type === "text") flush("text", key, b.text);
      else if (b.type === "thinking" && !b.redacted) flush("reasoning", key, b.thinking);
      else if (b.type === "toolCall") {
        if (!toolsStarted.has(b.id)) {
          toolsStarted.add(b.id);
          write({ type: "tool-input-start", toolCallId: b.id, toolName: b.name });
        }
        // While the model is still writing the call, its arguments as far as they go (the SQL
        // typing itself out), as a data part the UI replaces by id.
        const draft = JSON.stringify(b.arguments ?? {});
        if (!final && !toolsReady.has(b.id) && drafts.get(b.id) !== draft) {
          drafts.set(b.id, draft);
          write({
            type: "data-draft",
            id: b.id,
            data: { toolCallId: b.id, input: b.arguments ?? {} },
          } as UIMessageChunk);
        }
        if (final && !toolsReady.has(b.id)) {
          toolsReady.add(b.id);
          write({ type: "tool-input-available", toolCallId: b.id, toolName: b.name, input: b.arguments });
        }
      }
    });
  };

  const process = (view: View) => {
    last = view;
    for (const e of view.entries) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      const msg = e.model?.[0];
      if (e.kind === "pi.assistant" && msg?.role === "assistant") {
        blocks((msg as AssistantMessage).content, turn, true);
        close(`${turn}`);
        turn += 1;
      } else if (e.kind === "pi.tool-result" && msg?.role === "toolResult") {
        const r = msg as ToolResultMessage;
        const output = {
          text: r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"),
          details: r.details,
        };
        if (r.isError)
          write({
            type: "tool-output-error",
            toolCallId: r.toolCallId,
            errorText: output.text.slice(0, 2000),
          });
        else write({ type: "tool-output-available", toolCallId: r.toolCallId, output });
      }
    }
    const live = view.docs["pi.live"] as { generation?: { message?: AssistantMessage } } | undefined;
    const partial = live?.generation?.message;
    if (partial?.content) blocks(partial.content, turn, false);
  };

  watch.start(async (call) => {
    if (call.kind === "value") process(call.value as View);
  });
  const stop = () => void convo.abort(ctx).catch(() => {});
  options.signal.addEventListener("abort", stop, { once: true });
  try {
    const submission = await convo.submit({ type: "input", content: input }, ctx);
    const settled = await submission.wait(ctx);
    await new Promise((r) => setTimeout(r, 30)); // let the watch deliver the settling commit
    process(last);
    for (const id of [...open]) {
      write({ type: id.startsWith("text") ? "text-end" : "reasoning-end", id } as UIMessageChunk);
      open.delete(id);
    }
    if (stepOf >= 0) write({ type: "finish-step" });
    if (settled.status !== "done") {
      const failure = (
        last.docs["pi.live"] as { runFailure?: { reason: string; detail?: string } } | undefined
      )?.runFailure;
      const why = failure?.detail ?? ("reason" in settled ? String(settled.reason) : "no answer");
      write({ type: "error", errorText: `The agent stopped without an answer: ${why}` });
    }
  } finally {
    options.signal.removeEventListener("abort", stop);
    await watch.stop();
  }
}
