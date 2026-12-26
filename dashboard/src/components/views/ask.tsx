"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai";
import { ArrowUpIcon, BrainIcon, MessageSquareDashedIcon, RotateCcwIcon, SquareIcon } from "lucide-react";
import { useState } from "react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import {
  DEFAULT_EFFORT,
  DEFAULT_MODEL,
  type Effort,
  HARNESSES,
  type HarnessId,
  MODELS,
  type ModelId,
  type ToolDetails,
} from "@/lib/agent/catalog";
import { Answer } from "../agent/answer";
import { type Source, Sources } from "../agent/citations";
import { EffortSelector, HarnessSelector, ModelSelector } from "../agent/selectors";
import { ToolCall, type ToolState } from "../agent/tool-call";
import type { ViewProps } from "../dashboard";

const SUGGESTIONS = [
  "Which teams are over budget this month?",
  "Why did spend change in November 2026?",
  "What did the care bot cost last month, by model?",
  "Which day of the week do we spend the most on AI?",
  "Which models got cheaper per million tokens this year?",
  "How much spend has no app owner, and where?",
];

/** A chat id. crypto.randomUUID exists only in secure contexts (HTTPS or localhost); the demo
 * load balancer serves plain HTTP, so fall back to random bytes. */
function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
}

const transport = new DefaultChatTransport({ api: "/api/chat" });

type Part = UIMessage["parts"][number];

/** Every source a finished answer can cite, by its number. */
function sourcesOf(message: UIMessage): Map<number, Source> {
  const out = new Map<number, Source>();
  for (const p of message.parts) {
    if (!isToolUIPart(p) || p.state !== "output-available") continue;
    const d = (p.output as { details?: ToolDetails } | undefined)?.details;
    if (d?.cite) out.set(d.cite, d as Source);
  }
  return out;
}

function Reasoning({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine status={streaming ? "running" : undefined}>
            <TraceIcon>
              <BrainIcon />
            </TraceIcon>
            <TraceTitle>{streaming ? "Thinking…" : "Reasoning"}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{text}</p>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function AssistantTurn({ message, streaming }: { message: UIMessage; streaming: boolean }) {
  const drafts = new Map<string, Record<string, unknown>>();
  for (const p of message.parts) {
    if (p.type === "data-draft") {
      const d = p.data as { toolCallId: string; input: Record<string, unknown> };
      drafts.set(d.toolCallId, d.input);
    }
  }
  const sources = sourcesOf(message);
  const cited = [...sources.values()]
    .filter((s) => message.parts.some((p) => p.type === "text" && p.text.includes(`[${s.cite}]`)))
    .sort((a, b) => a.cite - b.cite);
  const lastText = message.parts.findLastIndex((p) => p.type === "text");
  const render = (p: Part, i: number) => {
    if (p.type === "reasoning")
      return p.text.trim() ? <Reasoning key={i} text={p.text} streaming={p.state === "streaming"} /> : null;
    if (isToolUIPart(p)) {
      const output = p.state === "output-available" ? (p.output as { details?: ToolDetails }) : undefined;
      return (
        <ToolCall
          key={p.toolCallId}
          draft={drafts.get(p.toolCallId)}
          tool={{
            toolCallId: p.toolCallId,
            name: getToolName(p),
            state: p.state as ToolState,
            input: p.input as Record<string, unknown> | undefined,
            details: output?.details,
            errorText: p.state === "output-error" ? p.errorText : undefined,
          }}
        />
      );
    }
    if (p.type === "text" && p.text.trim())
      return (
        <Answer
          key={i}
          id={`${message.id}-${i}`}
          text={p.text}
          streaming={streaming && i === lastText}
          sources={sources}
        />
      );
    return null;
  };
  return (
    <Message>
      <MessageContent className="w-full gap-3">
        {message.parts.map(render)}
        {!streaming && <Sources sources={cited} />}
      </MessageContent>
    </Message>
  );
}

/** Ask: natural-language questions answered by the data agent (Pi Durable over the helias tools). */
export function AskView({ providers }: ViewProps) {
  const [chatId, setChatId] = useState(newId);
  const { messages, sendMessage, status, stop, error, setMessages } = useChat({ id: chatId, transport });
  const [draft, setDraft] = useState("");
  const [harness, setHarness] = useState<HarnessId>(HARNESSES[0].id);
  // Opus 5.5 by default; the first configured model when this deployment has no Claude key.
  const [model, setModel] = useState<ModelId>(
    () =>
      (
        MODELS.find((m) => m.id === DEFAULT_MODEL && providers[m.provider]) ??
        MODELS.find((m) => providers[m.provider])
      )?.id ?? DEFAULT_MODEL,
  );
  const [effort, setEffort] = useState<Effort>(DEFAULT_EFFORT);
  const busy = status === "submitted" || status === "streaming";

  const ask = (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    void sendMessage({ text: q }, { body: { model, effort, harness } });
    setDraft("");
  };
  const newChat = () => {
    stop();
    setMessages([]);
    setChatId(newId());
  };

  return (
    <MessageScrollerProvider>
      <section
        aria-label="Ask the data"
        className="flex h-[calc(100dvh-8.5rem)] min-h-[32rem] flex-col overflow-hidden rounded-xl border border-border/80 bg-card"
      >
        <header className="flex flex-wrap items-center gap-2 border-b border-border/70 px-4 py-2.5">
          <HarnessSelector value={harness} onChange={setHarness} />
          <ModelSelector value={model} onChange={setModel} providers={providers} />
          <EffortSelector value={effort} onChange={setEffort} />
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-8 gap-1.5 text-[13px]"
            onClick={newChat}
            disabled={!messages.length}
          >
            <RotateCcwIcon aria-hidden /> New chat
          </Button>
        </header>

        <div className="relative min-h-0 flex-1">
          {messages.length === 0 ? (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageSquareDashedIcon />
                </EmptyMedia>
                <EmptyTitle>Ask about AI spend</EmptyTitle>
              </EmptyHeader>
              <ul className="flex max-w-2xl flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <li key={s}>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-auto rounded-full px-3 py-1.5 text-[13px] font-normal"
                      onClick={() => ask(s)}
                    >
                      {s}
                    </Button>
                  </li>
                ))}
              </ul>
            </Empty>
          ) : (
            <MessageScroller>
              <MessageScrollerViewport>
                <MessageScrollerContent aria-busy={busy} className="mx-auto max-w-3xl gap-6 px-5 py-6">
                  {messages.map((m, i) => (
                    <MessageScrollerItem key={m.id}>
                      {m.role === "user" ? (
                        <Message align="end">
                          <MessageContent>
                            <Bubble align="end" variant="muted">
                              <BubbleContent>
                                {m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}
                              </BubbleContent>
                            </Bubble>
                          </MessageContent>
                        </Message>
                      ) : (
                        <AssistantTurn message={m} streaming={busy && i === messages.length - 1} />
                      )}
                    </MessageScrollerItem>
                  ))}
                  {status === "submitted" && (
                    <MessageScrollerItem>
                      <Trace>
                        <TraceLine status="running">
                          <TraceIcon>
                            <BrainIcon />
                          </TraceIcon>
                          <TraceTitle>Starting…</TraceTitle>
                        </TraceLine>
                      </Trace>
                    </MessageScrollerItem>
                  )}
                  {error && (
                    <MessageScrollerItem>
                      <p role="alert" className="text-sm text-destructive">
                        {error.message}
                      </p>
                    </MessageScrollerItem>
                  )}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          )}
        </div>

        <form
          className="border-t border-border/70 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            ask(draft);
          }}
        >
          <InputGroup className="mx-auto max-w-3xl rounded-xl bg-background">
            <InputGroupTextarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  ask(draft);
                }
              }}
              placeholder="Ask about spend, budgets, models, teams…"
              aria-label="Question"
              className="max-h-40 min-h-11 p-3 text-[15px]"
            />
            <InputGroupAddon align="block-end">
              {busy ? (
                <InputGroupButton
                  type="button"
                  size="icon-sm"
                  variant="default"
                  className="ml-auto rounded-full"
                  onClick={() => stop()}
                  aria-label="Stop"
                >
                  <SquareIcon className="fill-current" />
                </InputGroupButton>
              ) : (
                <InputGroupButton
                  type="submit"
                  size="icon-sm"
                  variant="default"
                  className="ml-auto rounded-full"
                  // aria-disabled, not disabled: Input Group dims itself when it holds a disabled control.
                  aria-disabled={!draft.trim()}
                  aria-label="Send"
                >
                  <ArrowUpIcon />
                </InputGroupButton>
              )}
            </InputGroupAddon>
          </InputGroup>
        </form>
      </section>
    </MessageScrollerProvider>
  );
}
