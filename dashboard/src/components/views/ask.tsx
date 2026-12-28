"use client"

import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai"
import { ArrowUpIcon, BrainIcon, ChevronRightIcon, RotateCcwIcon, SquareIcon } from "lucide-react"
import { useState } from "react"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "@/components/ui/message-scroller"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import {
  DEFAULT_EFFORT,
  DEFAULT_MODEL,
  type Effort,
  HARNESSES,
  type HarnessId,
  MODELS,
  type ModelId,
  type ToolDetails,
} from "@/lib/agent/catalog"
import { Answer } from "../agent/answer"
import { type Source, Sources } from "../agent/citations"
import { EffortSelector, HarnessSelector, ModelSelector } from "../agent/selectors"
import { ToolCall, type ToolState } from "../agent/tool-call"
import type { ViewProps } from "../dashboard"

const SUGGESTIONS = [
  "Which teams are over budget this month?",
  "Why did spend change in November 2026?",
  "What did the care bot cost last month, by model?",
  "Which day of the week do we spend the most on AI?",
  "Which models got cheaper per million tokens this year?",
  "How much spend has no app owner, and where?",
]

/** A chat id. crypto.randomUUID exists only in secure contexts (HTTPS or localhost); the demo
 * load balancer serves plain HTTP, so fall back to random bytes. */
function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID()
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("")
}

const transport = new DefaultChatTransport({ api: "/api/chat" })

type Part = UIMessage["parts"][number]

/** Every source a finished answer can cite, by its number. */
function sourcesOf(message: UIMessage): Map<number, Source> {
  const out = new Map<number, Source>()
  for (const p of message.parts) {
    if (!isToolUIPart(p) || p.state !== "output-available") continue
    const d = (p.output as { details?: ToolDetails } | undefined)?.details
    if (d?.cite) out.set(d.cite, d as Source)
  }
  return out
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
          <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
            {text}
          </p>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

function AssistantTurn({ message, streaming }: { message: UIMessage; streaming: boolean }) {
  const drafts = new Map<string, Record<string, unknown>>()
  for (const p of message.parts) {
    if (p.type === "data-draft") {
      const d = p.data as { toolCallId: string; input: Record<string, unknown> }
      drafts.set(d.toolCallId, d.input)
    }
  }
  const sources = sourcesOf(message)
  const cited = [...sources.values()]
    .filter((s) => message.parts.some((p) => p.type === "text" && p.text.includes(`[${s.cite}]`)))
    .sort((a, b) => a.cite - b.cite)
  const lastText = message.parts.findLastIndex((p) => p.type === "text")
  const render = (p: Part, i: number) => {
    if (p.type === "reasoning")
      return p.text.trim() ? (
        <Reasoning key={i} text={p.text} streaming={p.state === "streaming"} />
      ) : null
    if (isToolUIPart(p)) {
      const output =
        p.state === "output-available" ? (p.output as { details?: ToolDetails }) : undefined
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
      )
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
      )
    return null
  }
  return (
    <Message>
      <MessageContent className="w-full gap-3">
        {message.parts.map(render)}
        {!streaming && <Sources sources={cited} />}
      </MessageContent>
    </Message>
  )
}

/**
 * Ask: natural-language questions answered by the data agent. The thread follows the answer as it
 * streams (Message Scroller autoScroll): it stays pinned to the bottom while text, tool calls and
 * sources arrive, lets go when the reader scrolls up, and picks up again at the bottom or from the
 * scroll-to-end button. Sending a question always returns to the bottom and follows.
 */
export function AskView({ providers }: ViewProps) {
  return (
    <MessageScrollerProvider autoScroll>
      <Chat providers={providers} />
    </MessageScrollerProvider>
  )
}

function Chat({ providers }: Pick<ViewProps, "providers">) {
  const { scrollToEnd } = useMessageScroller()
  const [chatId, setChatId] = useState(newId)
  const { messages, sendMessage, status, stop, error, setMessages } = useChat({
    id: chatId,
    transport,
  })
  const [draft, setDraft] = useState("")
  const [harness, setHarness] = useState<HarnessId>(HARNESSES[0].id)
  // Opus 5.5 by default; the first configured model when this deployment has no Claude key.
  const [model, setModel] = useState<ModelId>(
    () =>
      (
        MODELS.find((m) => m.id === DEFAULT_MODEL && providers[m.provider]) ??
        MODELS.find((m) => providers[m.provider])
      )?.id ?? DEFAULT_MODEL,
  )
  const [effort, setEffort] = useState<Effort>(DEFAULT_EFFORT)
  const busy = status === "submitted" || status === "streaming"

  const ask = (text: string) => {
    const q = text.trim()
    if (!q || busy) return
    void sendMessage({ text: q }, { body: { model, effort, harness } })
    setDraft("")
    scrollToEnd({ behavior: "smooth" }) // back to the bottom, and follow the answer from there
  }
  const newChat = () => {
    stop()
    setMessages([])
    setChatId(newId())
  }

  return (
    <section
      aria-label="Ask the data"
      className="-mb-14 flex h-[calc(100dvh-9rem)] min-h-[32rem] flex-col"
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
        <HarnessSelector value={harness} onChange={setHarness} />
        <ModelSelector value={model} onChange={setModel} providers={providers} />
        <EffortSelector value={effort} onChange={setEffort} />
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto h-9 gap-1.5 text-[14px]"
          onClick={newChat}
          disabled={!messages.length}
        >
          <RotateCcwIcon aria-hidden /> New chat
        </Button>
      </header>

      <div className="relative min-h-0 flex-1">
        {messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-3xl flex-col justify-center overflow-y-auto py-6">
            <h2 className="text-display">What do you want to know?</h2>
            <ul className="mt-6 border-t border-border">
              {SUGGESTIONS.map((s) => (
                <li key={s} className="border-b border-border last:border-b-0">
                  <button
                    type="button"
                    onClick={() => ask(s)}
                    className="group flex w-full items-center justify-between gap-4 rounded-sm py-3.5 text-left text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="decoration-1 underline-offset-4 group-hover:underline">
                      {s}
                    </span>
                    <ChevronRightIcon
                      className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
                      aria-hidden
                    />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <MessageScroller>
            <MessageScrollerViewport>
              <MessageScrollerContent
                aria-busy={busy}
                className="mx-auto max-w-3xl gap-6 px-5 py-6"
              >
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
        className="pt-3"
        onSubmit={(e) => {
          e.preventDefault()
          ask(draft)
        }}
      >
        <InputGroup className="mx-auto max-w-3xl rounded-2xl border-input bg-card shadow-raised">
          <InputGroupTextarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                ask(draft)
              }
            }}
            placeholder="Ask about spend, budgets, models, teams…"
            aria-label="Question"
            className="max-h-40 min-h-11 px-4 pt-3.5 pb-1 text-[16px]"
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
                className="ml-auto rounded-full bg-brand text-brand-foreground hover:bg-brand/90"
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
  )
}
