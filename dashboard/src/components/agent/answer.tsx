"use client";

import "@pierre/words/styles.css";
import { Markdown, type ReactiveIslands } from "@pierre/words/react";
import { Citation, type Source } from "./citations";

/**
 * The agent's answer, as Markdown streamed by @pierre/words: unfinished syntax is repaired while
 * it arrives and new words fade in. Once the answer is complete, each [n] that names a source
 * becomes an inline citation (an island in Words' :cite[n]{id} directive form).
 */
export function Answer({
  text,
  streaming,
  sources,
  id,
}: {
  text: string;
  streaming: boolean;
  sources: Map<number, Source>;
  id: string;
}) {
  let k = 0;
  const source = streaming
    ? text
    : text.replace(/\[(\d{1,2})\](?!\()/g, (m, n: string) =>
        sources.has(Number(n)) ? `:cite[${n}]{id="${id}-c${k++}"}` : m,
      );
  const islands: ReactiveIslands = {
    cite: {
      inline: true,
      fallback: "",
      render: (data) => {
        const n = Number((data as { label?: string }).label);
        return Number.isFinite(n) ? <Citation n={n} source={sources.get(n)} /> : null;
      },
    },
  };
  return (
    <Markdown
      isAnimating={streaming}
      animated={{ animation: "fadeIn", duration: 160 }}
      caret={streaming ? "circle" : undefined}
      islands={islands}
      className="agent-answer text-[15px] leading-relaxed"
    >
      {source}
    </Markdown>
  );
}
