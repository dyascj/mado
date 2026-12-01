import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { UseNavigateResult } from "@tanstack/react-router";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../../lib/storage";
import { buildThreadRouteParams } from "../../threadRoutes";
import {
  EMPTY_TAB_HISTORY,
  forgetTabs,
  renameTabKey,
  stepTabHistory,
  visitTab,
  type TabHistory,
} from "./ThreadTabs.logic";

/*
 * The title bar's working set: which tabs are open, in what order, which are
 * pinned, and the order you visited them in. Tab keys are `draft:<id>` or a
 * scoped thread key. This is client state only; closing a tab never touches
 * the thread on the server.
 */

const CLOSED_LIMIT = 20;
// Keeps a long-lived order from growing forever; the oldest tabs go first.
const OPEN_LIMIT = 200;

interface WorkspaceTabsState {
  /** Open tabs in strip order. Keys whose thread is not loaded yet stay, hidden. */
  readonly open: readonly string[];
  readonly pinned: readonly string[];
  readonly history: TabHistory;
  /** Recently closed thread tabs, newest first, for Reopen closed tab. */
  readonly closed: readonly string[];
  /** The tab that was showing last, for restoring the window on launch. */
  readonly lastActive: string | null;
  /** Custom names for project groups in the strip, by project key. */
  readonly groupLabels: Readonly<Record<string, string>>;
  readonly collapsedGroups: readonly string[];
  /** Set once the strip was first filled from the threads that used to make it up. */
  readonly seeded: boolean;
  /** The strip is on screen, so it owns Mod+1..9 and next/previous. Not persisted. */
  readonly stripMounted: boolean;

  readonly seed: (keys: readonly string[]) => void;
  /** Opens a tab at the end (or right after `after`) unless it is open already. */
  readonly openTab: (key: string, after?: string | null) => void;
  readonly closeTabs: (keys: readonly string[]) => void;
  readonly setOrder: (keys: readonly string[]) => void;
  readonly renameTab: (from: string, to: string) => void;
  readonly togglePinned: (key: string) => void;
  readonly visit: (key: string) => void;
  /** Moves through the visit history; returns the tab to show, or null at an end. */
  readonly step: (delta: 1 | -1) => string | null;
  /** Takes the newest closed tab off the closed list. */
  readonly popClosed: (isOpenable: (key: string) => boolean) => string | null;
  readonly setGroupLabel: (projectKey: string, label: string | null) => void;
  readonly toggleGroupCollapsed: (projectKey: string) => void;
  readonly setStripMounted: (mounted: boolean) => void;
}

const isDraftKey = (key: string) => key.startsWith("draft:");

export const useWorkspaceTabsStore = create<WorkspaceTabsState>()(
  persist(
    (set, get) => ({
      open: [],
      pinned: [],
      history: EMPTY_TAB_HISTORY,
      closed: [],
      lastActive: null,
      groupLabels: {},
      collapsedGroups: [],
      seeded: false,
      stripMounted: false,

      seed: (keys) =>
        set((state) =>
          state.seeded
            ? state
            : { seeded: true, open: [...new Set([...state.open, ...keys])].slice(-OPEN_LIMIT) },
        ),

      openTab: (key, after = null) =>
        set((state) => {
          if (state.open.includes(key)) return state;
          const at = after === null ? -1 : state.open.indexOf(after);
          const open =
            at === -1
              ? [...state.open, key]
              : [...state.open.slice(0, at + 1), key, ...state.open.slice(at + 1)];
          return {
            open: open.slice(-OPEN_LIMIT),
            closed: state.closed.filter((candidate) => candidate !== key),
          };
        }),

      closeTabs: (keys) =>
        set((state) => {
          const closing = new Set(keys.filter((key) => state.open.includes(key)));
          if (closing.size === 0) return state;
          // Drafts are discarded with their tab, so there is nothing to reopen.
          const reopenable = [...closing].filter((key) => !isDraftKey(key)).reverse();
          return {
            open: state.open.filter((key) => !closing.has(key)),
            pinned: state.pinned.filter((key) => !closing.has(key)),
            history: forgetTabs(state.history, closing),
            closed: [...reopenable, ...state.closed.filter((key) => !closing.has(key))].slice(
              0,
              CLOSED_LIMIT,
            ),
            lastActive:
              state.lastActive !== null && closing.has(state.lastActive) ? null : state.lastActive,
          };
        }),

      setOrder: (keys) => set({ open: [...keys] }),

      renameTab: (from, to) =>
        set((state) => {
          if (!state.open.includes(from)) return state;
          return {
            open: renameTabKey(state.open, from, to),
            pinned: renameTabKey(state.pinned, from, to),
            history: {
              ...state.history,
              entries: state.history.entries.map((key) => (key === from ? to : key)),
            },
            lastActive: state.lastActive === from ? to : state.lastActive,
          };
        }),

      togglePinned: (key) =>
        set((state) => ({
          pinned: state.pinned.includes(key)
            ? state.pinned.filter((candidate) => candidate !== key)
            : [...state.pinned, key],
        })),

      visit: (key) =>
        set((state) => {
          const history = visitTab(state.history, key);
          return history === state.history && state.lastActive === key
            ? state
            : { history, lastActive: key };
        }),

      step: (delta) => {
        const stepped = stepTabHistory(get().history, delta);
        if (stepped === null) return null;
        set({ history: stepped.history });
        return stepped.key;
      },

      popClosed: (isOpenable) => {
        const key = get().closed.find(isOpenable) ?? null;
        if (key === null) return null;
        set((state) => ({ closed: state.closed.filter((candidate) => candidate !== key) }));
        return key;
      },

      setGroupLabel: (projectKey, label) =>
        set((state) => {
          const groupLabels = { ...state.groupLabels };
          const trimmed = label?.trim() ?? "";
          if (trimmed === "") delete groupLabels[projectKey];
          else groupLabels[projectKey] = trimmed;
          return { groupLabels };
        }),

      toggleGroupCollapsed: (projectKey) =>
        set((state) => ({
          collapsedGroups: state.collapsedGroups.includes(projectKey)
            ? state.collapsedGroups.filter((key) => key !== projectKey)
            : [...state.collapsedGroups, projectKey],
        })),

      setStripMounted: (mounted) => set({ stripMounted: mounted }),
    }),
    {
      name: "mado:workspace-tabs:v1",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      version: 1,
      partialize: (state) => ({
        open: state.open,
        pinned: state.pinned,
        history: state.history,
        closed: state.closed,
        lastActive: state.lastActive,
        groupLabels: state.groupLabels,
        collapsedGroups: state.collapsedGroups,
        seeded: state.seeded,
      }),
    },
  ),
);

export function readWorkspaceTabs() {
  return useWorkspaceTabsStore.getState();
}

/** Shows a tab's thread or draft. */
export function navigateToTab(
  navigate: UseNavigateResult<string>,
  key: string,
  options: { readonly replace?: boolean } = {},
) {
  if (isDraftKey(key)) {
    void navigate({
      to: "/draft/$draftId",
      params: { draftId: key.slice("draft:".length) },
      replace: options.replace ?? false,
    });
    return;
  }
  const ref = parseScopedThreadKey(key);
  if (ref === null) return;
  void navigate({
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(ref),
    replace: options.replace ?? false,
  });
}

/** Focus is in the right panel, which keeps Mod+T, Mod+W and Mod+Shift+T for its own tabs. */
export function isRightPanelFocused(): boolean {
  return (
    typeof document !== "undefined" &&
    document.activeElement?.closest('[data-workspace-area="panel"]') != null
  );
}

/** The pointer is over the title bar strip, for dropping a side chat back into it. */
export function isOverTabStrip(point: { x: number; y: number }): boolean {
  const strip = document.querySelector("[data-thread-tab-strip]");
  if (!strip) return false;
  const rect = strip.getBoundingClientRect();
  return (
    point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom
  );
}
