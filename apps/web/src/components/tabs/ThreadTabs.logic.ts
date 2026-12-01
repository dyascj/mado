/*
 * Pure rules behind the title bar tabs. Tabs are a working set you open and
 * close yourself: they keep the place you gave them, new ones join at the end,
 * pinned ones sit first, and a closing tab holds its slot while it folds away.
 */

/** Saved order first, then tabs it has not seen yet, in their default order. */
export function orderTabKeys(saved: readonly string[], present: readonly string[]): string[] {
  const presentSet = new Set(present);
  const savedSet = new Set(saved);
  return [
    ...saved.filter((key) => presentSet.has(key)),
    ...present.filter((key) => !savedSet.has(key)),
  ];
}

/**
 * Writes a reordered visible strip back into the saved order. Visible keys
 * trade places among their own slots, so tabs hidden by the project filter
 * come back where they were.
 */
export function applyVisibleOrder(saved: readonly string[], visible: readonly string[]): string[] {
  const visibleSet = new Set(visible);
  let next = 0;
  return saved.map((key) => (visibleSet.has(key) ? visible[next++]! : key));
}

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

/**
 * The strip to render: the current keys, plus tabs that just closed, each
 * kept right after the tab that preceded it before it closed.
 */
export function mergeClosingKeys(
  previous: readonly string[],
  current: readonly string[],
  closing: ReadonlySet<string>,
): string[] {
  const merged = [...current];
  for (const key of previous) {
    if (!closing.has(key) || merged.includes(key)) continue;
    let at = 0;
    for (let index = previous.indexOf(key) - 1; index >= 0; index -= 1) {
      const anchor = merged.indexOf(previous[index]!);
      if (anchor >= 0) {
        at = anchor + 1;
        break;
      }
    }
    merged.splice(at, 0, key);
  }
  return merged;
}

/** The tab to show after closing one: the nearest to the left, else to the right. */
export function neighborKey(keys: readonly string[], closing: string): string | null {
  const index = keys.indexOf(closing);
  if (index === -1) return null;
  return keys[index - 1] ?? keys[index + 1] ?? null;
}

/** The tabs a "Close others / to the right / to the left / all" action takes. Pinned tabs stay. */
export function tabsToClose(
  keys: readonly string[],
  key: string | null,
  side: "others" | "left" | "right" | "all",
  pinned: ReadonlySet<string> = new Set(),
): string[] {
  const index = key === null ? -1 : keys.indexOf(key);
  const unpinned = (list: readonly string[]) => list.filter((candidate) => !pinned.has(candidate));
  if (side === "all") return unpinned(keys);
  if (index < 0) return [];
  if (side === "left") return unpinned(keys.slice(0, index));
  if (side === "right") return unpinned(keys.slice(index + 1));
  return unpinned(keys.filter((candidate) => candidate !== key));
}

/** Pinned tabs first, each group keeping its own order. */
export function pinnedFirst(keys: readonly string[], pinned: ReadonlySet<string>): string[] {
  return [...keys.filter((key) => pinned.has(key)), ...keys.filter((key) => !pinned.has(key))];
}

/** Strip position for Mod+1..9: 1-8 take that tab, 9 always takes the last one. */
export function tabForJump(keys: readonly string[], jumpIndex: number): string | null {
  if (keys.length === 0) return null;
  if (jumpIndex >= 8) return keys[keys.length - 1]!;
  return keys[jumpIndex] ?? null;
}

/** The next or previous tab in strip order, wrapping at the ends. */
export function adjacentTab(
  keys: readonly string[],
  current: string | null,
  direction: 1 | -1,
): string | null {
  if (keys.length === 0) return null;
  const index = current === null ? -1 : keys.indexOf(current);
  if (index === -1) return direction === 1 ? keys[0]! : keys[keys.length - 1]!;
  return keys[(index + direction + keys.length) % keys.length]!;
}

/*
 * Back and forward walk the tabs you actually visited, like a browser: a
 * visit after going back drops the forward entries, and closed tabs leave
 * the history.
 */
export interface TabHistory {
  readonly entries: readonly string[];
  readonly index: number;
}

export const EMPTY_TAB_HISTORY: TabHistory = { entries: [], index: -1 };
const TAB_HISTORY_LIMIT = 50;

export function visitTab(history: TabHistory, key: string): TabHistory {
  if (history.entries[history.index] === key) return history;
  const entries = [...history.entries.slice(0, history.index + 1), key].slice(-TAB_HISTORY_LIMIT);
  return { entries, index: entries.length - 1 };
}

/** The entry `delta` steps away, or null at either end. */
export function stepTabHistory(
  history: TabHistory,
  delta: 1 | -1,
): { history: TabHistory; key: string } | null {
  const index = history.index + delta;
  const key = history.entries[index];
  return key === undefined ? null : { history: { ...history, index }, key };
}

/**
 * History without the closed tabs. Neighbors that become equal merge, and the
 * position stays on the entry you were on, or the nearest one before it.
 */
export function forgetTabs(history: TabHistory, closed: ReadonlySet<string>): TabHistory {
  const entries: string[] = [];
  let index = -1;
  history.entries.forEach((key, at) => {
    if (closed.has(key)) return;
    if (entries[entries.length - 1] !== key) entries.push(key);
    if (at <= history.index) index = entries.length - 1;
  });
  return { entries, index };
}

/** Replaces a key everywhere it appears, for a draft that became a thread. */
export function renameTabKey(keys: readonly string[], from: string, to: string): string[] {
  const renamed = keys.map((key) => (key === from ? to : key));
  return renamed.filter((key, index) => renamed.indexOf(key) === index);
}

/**
 * Consecutive tabs from the same project form a run. Each run with more than
 * one project in the strip gets a group chip in front of it.
 */
export function projectRuns<T extends { readonly key: string; readonly projectKey: string }>(
  items: readonly T[],
): Array<{ readonly projectKey: string; readonly items: T[] }> {
  const runs: Array<{ projectKey: string; items: T[] }> = [];
  for (const item of items) {
    const last = runs[runs.length - 1];
    if (last && last.projectKey === item.projectKey) last.items.push(item);
    else runs.push({ projectKey: item.projectKey, items: [item] });
  }
  return runs;
}

/**
 * Rename commit rule: trim, reject empty (the caller toasts), and skip the
 * mutation when nothing changed.
 */
export function resolveRenameCommit(input: {
  readonly title: string;
  readonly originalTitle: string;
}): { action: "commit"; title: string } | { action: "reject-empty" } | { action: "noop" } {
  const trimmed = input.title.trim();
  if (trimmed.length === 0) return { action: "reject-empty" };
  if (trimmed === input.originalTitle) return { action: "noop" };
  return { action: "commit", title: trimmed };
}
