import { useSyncExternalStore } from "react";
import { join, type Older, type Recent, readFirst, readOlder } from "./parts";
import { DATA_URL, type Dataset, type SpendRow, type UsageRow } from "./types";

/**
 * The dataset in the browser: one download per page load, apart from the page itself, so the shell
 * paints at once and a reload of unchanged data costs a 304. The last two months come first and are
 * all the default views need; the history follows behind them.
 */
let recent: Recent | null = null;
let whole: Dataset | null = null;
let started = false;
const listeners = new Set<() => void>();
const tell = () => {
  for (const l of listeners) l();
};

const EMPTY: Recent = {
  loadedAt: "",
  firstDay: "",
  since: "",
  spend: [],
  usage: [],
  unit: [],
  monthly: [],
  budget: [],
  recon: [],
  dq: [],
  health: [],
  closes: [],
  restatements: [],
  mock: [],
};

/**
 * Waits for a moment with nothing else to do, so that reading the history never holds up a click or
 * the first charts; at most a tenth of a second, for a view that is waiting for it.
 */
const idle = () =>
  new Promise<unknown>((done) =>
    // Safari has no requestIdleCallback.
    typeof requestIdleCallback === "function"
      ? requestIdleCallback(done, { timeout: 100 })
      : setTimeout(done, 16),
  );

async function* linesOf(body: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<string> {
  const reader = body
    .pipeThrough(new DecompressionStream("gzip"))
    .pipeThrough(new TextDecoderStream())
    .getReader();
  let line: string[] = []; // the pieces of the line being received
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const [end = "", ...next] = value.split("\n");
    line.push(end);
    for (const start of next) {
      yield line.join("");
      line = [start];
    }
  }
  yield line.join("");
}

async function load(): Promise<void> {
  const res = await fetch(DATA_URL);
  if (!res.ok || !res.body) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(error ?? `The server answered ${res.status}`);
  }
  const older: Older[] = [];
  for await (const line of linesOf(res.body)) {
    if (recent) older.push(readOlder(line));
    else {
      recent = readFirst(line);
      tell();
    }
    await idle();
  }
  whole = join(recent as Recent, older);
  tell();
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  if (!started) {
    started = true;
    load().catch((err) => {
      const failed = { ...EMPTY, error: err instanceof Error ? err.message : String(err) };
      recent ??= failed; // what has arrived stays
      whole = failed;
      tell();
    });
  }
  return () => {
    listeners.delete(onChange);
  };
}

const none = () => null;

/** The last two months; null on the server, during hydration and until they have arrived. */
export const useRecent = (): Recent | null => useSyncExternalStore(subscribe, () => recent, none);

/** The whole dataset once it has arrived, for a view that needs it; the others don't render again. */
export const useWhole = (needed: boolean): Dataset | null =>
  useSyncExternalStore(subscribe, () => (needed ? whole : null), none);

const todays = new WeakMap<Dataset, Dataset>();
const moved = <T extends SpendRow | UsageRow>(rows: readonly T[]): T[] =>
  rows.map((r) => ({
    ...r,
    teamEnv: r.curTeamEnv,
    department: r.curDepartment,
    costCenter: r.curCostCenter,
  }));

/** The same dataset with its history under today's org (filter `attr=current`), built once. */
export function underTodaysOrg(data: Dataset): Dataset {
  let out = todays.get(data);
  if (!out) {
    out = { ...data, spend: moved(data.spend), usage: moved(data.usage) };
    todays.set(data, out);
  }
  return out;
}
