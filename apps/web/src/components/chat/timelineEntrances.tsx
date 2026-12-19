import { useEffect, useState } from "react";

// One-shot entrances play once for an item that arrived moments ago, never
// for history or a row the virtualizer remounts.

const ENTRANCE_WINDOW_MS = 4000;
export const PROMPT_RISE_MS = 560;
export const PLAN_STEPS_MS = 3200;
const playedEntrances = new Set<string>();

export function useOneShotEntrance(id: string, createdAt: string | undefined, durationMs: number) {
  const [fresh] = useState(() => {
    if (!createdAt || playedEntrances.has(id)) return false;
    return Math.abs(Date.now() - Date.parse(createdAt)) < ENTRANCE_WINDOW_MS;
  });
  const [done, setDone] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timer that ends the entrance and marks it played so remounts skip it
  useEffect(() => {
    if (!fresh) return;
    playedEntrances.add(id);
    const timer = setTimeout(() => setDone(true), durationMs);
    return () => clearTimeout(timer);
  }, [durationMs, fresh, id]);
  return fresh && !done;
}
