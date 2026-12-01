import {
  parseScopedThreadKey,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  AuthOrchestrationOperateScope,
  isListedThreadLineage,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate, useParams, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { msg, useGT, useMessages } from "gt-react";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  Columns2Icon,
  GitBranchIcon,
  Link2Icon,
  MessageCircleQuestionIcon,
  PinIcon,
  PlusIcon,
  ShieldQuestionIcon,
  SquarePenIcon,
  TerminalIcon,
  UserRoundIcon,
  XIcon,
} from "lucide-react";
import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { isCommandPaletteOpen } from "../../commandPaletteBus";
import {
  composerDraftHasUserContent,
  DraftId,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { getLocalStorageItem } from "../../hooks/useLocalStorage";
import { useSidebarProjectScope } from "../../hooks/useSidebarProjectGroups";
import { useThreadActionMenu } from "../../hooks/useThreadActionMenu";
import { useThreadActions } from "../../hooks/useThreadActions";
import { useSupportsMultiplePullRequests } from "../../hooks/useSupportsMultiplePullRequests";
import { m } from "../../i18n/messages";
import { releaseComposerDraftUploads } from "../../lib/composerDraftUploads";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { readLocalApi } from "../../localApi";
import {
  deriveProviderEntriesByEnvironment,
  type ProviderInstanceEntry,
} from "../../providerInstances";
import { useRightPanelStore } from "../../rightPanelStore";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { registerCommands } from "../../shortcuts/dispatcher";
import {
  useAllEnvironmentShellsBootstrapped,
  useProjects,
  useThreadShells,
} from "../../state/entities";
import { environmentServerConfigsAtom, primaryServerKeybindingsAtom } from "../../state/server";
import { shortcutLabelForCommand, threadJumpCommandForIndex } from "../../keybindings";
import { readEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { resolveThreadRouteRef } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { getTriggerDisplayModelName } from "../chat/providerIconUtils";
import { canShareWithGuestAtom } from "../chat/guestShareAvailability";
import { ProjectFavicon } from "../ProjectFavicon";
import {
  hasUnseenCompletion,
  resolveSidebarThreadStatus,
  resolveThreadLastVisitedAt,
  sortThreadsForSidebar,
  threadShortcutContext,
  useThreadJumpHintsVisible,
} from "../Sidebar.logic";
import { JumpHintBadge } from "../sidebar/SidebarThreadRow";
import { isAppModalPage } from "../sidebar/mainAppLocation";
import { ThreadHoverCard, ThreadHoverCardPopup } from "../ThreadHoverCard";
import { ThreadPullRequestsMiniList } from "../ThreadStatusIndicators";
import { useStartNewThread } from "../sidebar/useStartNewThread";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  adjacentTab,
  applyVisibleOrder,
  neighborKey,
  orderTabKeys,
  pinnedFirst,
  projectRuns,
  resolveRenameCommit,
  tabForJump,
  tabsToClose,
} from "./ThreadTabs.logic";
import { isRightPanelFocused, navigateToTab, useWorkspaceTabsStore } from "./workspaceTabsStore";
import { TabLabel, TabMotionSlot, useTabMotion, useTabReorder } from "./useTabMotion";

// Title bar tabs: the threads and drafts you opened, in the order you gave
// them. Closing a tab only closes the tab; settling is its own action.

type TabItem =
  | {
      readonly kind: "draft";
      readonly key: string;
      readonly draftId: DraftId;
      readonly projectKey: string;
      readonly title: string;
      readonly hasContent: boolean;
    }
  | {
      readonly kind: "thread";
      readonly key: string;
      readonly ref: ScopedThreadRef;
      readonly thread: EnvironmentThreadShell;
      readonly projectKey: string;
    };

type TabStatus = {
  readonly kind:
    | "preparing"
    | "working"
    | "waiting"
    | "approval"
    | "input"
    | "request"
    | "failed"
    | "limited"
    | "done";
  readonly label: string;
};

const STATUS_LABEL = {
  preparing: msg("Preparing"),
  working: msg("Working"),
  waiting: msg("Waiting"),
  approval: msg("Needs approval"),
  input: msg("Needs input"),
  request: msg("Guest request"),
  failed: msg("Failed"),
  limited: msg("Usage limit reached"),
  done: msg("Done"),
} as const satisfies Record<TabStatus["kind"], string>;

// The order the strip used before tabs were opened by hand, read once to seed it.
const LEGACY_TAB_ORDER_STORAGE_KEY = "t3code:tab-order:v1";
const LegacyTabOrderSchema = Schema.Array(Schema.String);

// A draft becoming a thread remounts the chat view; the strip picks up where it was.
let rememberedScrollLeft = 0;

function readLegacyOrder(): readonly string[] {
  try {
    return getLocalStorageItem(LEGACY_TAB_ORDER_STORAGE_KEY, LegacyTabOrderSchema) ?? [];
  } catch {
    return [];
  }
}

function conversationRect(): DOMRect | null {
  return (
    document
      .querySelector<HTMLElement>('[data-workspace-area="conversation"]')
      ?.getBoundingClientRect() ?? null
  );
}

export function ThreadTabs() {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const router = useRouter();
  const startNewThread = useStartNewThread();
  const threads = useThreadShells();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const projects = useProjects();
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const draftThreadsByThreadKey = useComposerDraftStore((store) => store.draftThreadsByThreadKey);
  const draftsByThreadKey = useComposerDraftStore((store) => store.draftsByThreadKey);
  const clearDraftThread = useComposerDraftStore((store) => store.clearDraftThread);
  const { settleThread } = useThreadActions();
  const { scopedGroups } = useSidebarProjectScope();
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const openKeys = useWorkspaceTabsStore((state) => state.open);
  const pinnedKeys = useWorkspaceTabsStore((state) => state.pinned);
  const seeded = useWorkspaceTabsStore((state) => state.seeded);
  const groupLabels = useWorkspaceTabsStore((state) => state.groupLabels);
  const collapsedGroups = useWorkspaceTabsStore((state) => state.collapsedGroups);

  const routeThreadRef = useParams({
    strict: false,
    select: (params) => resolveThreadRouteRef(params),
  });
  const routeDraftId = useParams({
    strict: false,
    select: (params) => ("draftId" in params ? String(params.draftId) : null),
  });
  const activeKey =
    routeDraftId !== null
      ? `draft:${routeDraftId}`
      : routeThreadRef
        ? scopedThreadKey(routeThreadRef)
        : null;

  const providerEntriesByEnvironment = deriveProviderEntriesByEnvironment(
    [...serverConfigs].map(
      ([environmentId, config]) => [environmentId, config.providers, config.settings] as const,
    ),
  );
  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );
  const threadByKey = new Map(
    threads.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      thread,
    ]),
  );
  const scopedProjectKeys =
    scopedGroups.length > 0
      ? new Set(
          scopedGroups.flatMap((group) =>
            group.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
          ),
        )
      : null;

  // The first run fills the strip with what used to make it up: unsent drafts and
  // the open threads (pinned and active, not settled or snoozed).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- seeds the persisted tab store once the thread shells have loaded
  useEffect(() => {
    if (seeded || !bootstrapped) return;
    const now = new Date().toISOString();
    const drafts = Object.entries(draftThreadsByThreadKey)
      .filter(([draftKey, session]) => {
        const composer = draftsByThreadKey[draftKey];
        return session.promotedTo == null && !!composer && composerDraftHasUserContent(composer);
      })
      .map(([draftKey]) => `draft:${draftKey}`);
    const open = threads.filter((thread) => {
      if (thread.archivedAt !== null || !isListedThreadLineage(thread.lineage)) return false;
      const capabilities = serverConfigs.get(thread.environmentId)?.environment.capabilities;
      if (capabilities?.threadSnooze === true && effectiveSnoozed(thread, { now })) return false;
      return !(capabilities?.threadSettlement === true && thread.settledOverride === "settled");
    });
    const threadKeys = [
      ...open.filter((thread) => thread.pinnedAt != null),
      ...sortThreadsForSidebar(open.filter((thread) => thread.pinnedAt == null)),
    ].map((thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)));
    readWorkspaceTabsSeed(orderTabKeys(readLegacyOrder(), [...drafts, ...threadKeys]));
  }, [bootstrapped, draftThreadsByThreadKey, draftsByThreadKey, seeded, serverConfigs, threads]);

  // Showing a thread or draft opens its tab and records the visit, once per
  // route change: a tab closed while the route is still leaving it stays closed.
  // A draft that became a thread hands the thread its tab, and a draft that is
  // gone takes its tab with it.
  const openedForRouteRef = useRef<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the route and draft promotions into the persisted tab store
  useEffect(() => {
    const store = useWorkspaceTabsStore.getState();
    for (const [draftKey, session] of Object.entries(draftThreadsByThreadKey)) {
      if (session.promotedTo && store.open.includes(`draft:${draftKey}`)) {
        store.renameTab(`draft:${draftKey}`, scopedThreadKey(session.promotedTo));
      }
    }
    const goneDrafts = useWorkspaceTabsStore
      .getState()
      .open.filter(
        (key) =>
          key.startsWith("draft:") &&
          key !== activeKey &&
          draftThreadsByThreadKey[key.slice("draft:".length)] === undefined,
      );
    if (goneDrafts.length > 0) store.closeTabs(goneDrafts);
    if (activeKey === null || openedForRouteRef.current === activeKey) return;
    openedForRouteRef.current = activeKey;
    store.openTab(activeKey);
    store.visit(activeKey);
  }, [activeKey, draftThreadsByThreadKey, openedForRouteRef]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the sidebar the strip is on screen and owns the jump shortcuts
  useEffect(() => {
    useWorkspaceTabsStore.getState().setStripMounted(true);
    return () => useWorkspaceTabsStore.getState().setStripMounted(false);
  }, []);

  const itemFor = (key: string): TabItem | null => {
    if (key.startsWith("draft:")) {
      const draftKey = key.slice("draft:".length);
      const session = draftThreadsByThreadKey[draftKey];
      if (!session || session.promotedTo != null) return null;
      const composer = draftsByThreadKey[draftKey];
      return {
        kind: "draft",
        key,
        draftId: DraftId.make(draftKey),
        projectKey: `${session.environmentId}:${session.projectId}`,
        title: composer?.prompt.trim().split("\n")[0] || gt("New thread"),
        hasContent: !!composer && composerDraftHasUserContent(composer),
      };
    }
    const thread = threadByKey.get(key);
    // Not loaded yet, or archived or deleted: the tab waits, hidden.
    if (!thread || thread.archivedAt !== null) return null;
    return {
      kind: "thread",
      key,
      ref: scopeThreadRef(thread.environmentId, thread.id),
      thread,
      projectKey: `${thread.environmentId}:${thread.projectId}`,
    };
  };

  const pinnedSet = new Set(pinnedKeys);
  const collapsedSet = new Set(collapsedGroups);
  const stripKeys = pinnedFirst(
    activeKey !== null && !openKeys.includes(activeKey) ? [...openKeys, activeKey] : openKeys,
    pinnedSet,
  );
  const allItems = stripKeys
    .map(itemFor)
    .filter((item): item is TabItem => item !== null)
    .filter(
      (item) =>
        scopedProjectKeys === null ||
        item.key === activeKey ||
        pinnedSet.has(item.key) ||
        scopedProjectKeys.has(item.projectKey),
    );
  const pinnedItems = allItems.filter((item) => pinnedSet.has(item.key));
  const unpinnedItems = allItems.filter((item) => !pinnedSet.has(item.key));
  // Project groups show once the strip mixes projects.
  const grouped = new Set(unpinnedItems.map((item) => item.projectKey)).size > 1;
  const runs = grouped ? projectRuns(unpinnedItems) : [];
  const runStartByKey = new Map(runs.map((run) => [run.items[0]!.key, run]));
  const items = [
    ...pinnedItems,
    ...unpinnedItems.filter(
      (item) => !grouped || !collapsedSet.has(item.projectKey) || item.key === activeKey,
    ),
  ];
  const keys = items.map((item) => item.key);
  // Holding the modifier shows which number reaches each tab; 9 is always the last one.
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const showJumpHints = useThreadJumpHintsVisible(keybindings, routeThreadRef ?? null);
  const jumpLabelFor = (index: number): string | null => {
    if (!showJumpHints) return null;
    const commandIndex = index < 8 ? index : index === keys.length - 1 ? 8 : null;
    const command = commandIndex === null ? null : threadJumpCommandForIndex(commandIndex);
    return command ? shortcutLabelForCommand(keybindings, command) : null;
  };
  const latest = useRef({ keys, items, activeKey });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the rendered strip to a ref the keyboard commands read
  useLayoutEffect(() => {
    latest.current = { keys, items, activeKey };
  });

  const statusOf = (item: TabItem): TabStatus | null => {
    if (item.kind === "draft") return null;
    const status = resolveSidebarThreadStatus(item.thread);
    if (status !== "ready") return { kind: status, label: messages(STATUS_LABEL[status]) };
    const lastVisitedAt = resolveThreadLastVisitedAt(
      item.thread.lastVisitedAt,
      localLastVisitedAtById[item.key],
    );
    return item.key !== activeKey && hasUnseenCompletion({ ...item.thread, lastVisitedAt })
      ? { kind: "done", label: messages(STATUS_LABEL.done) }
      : null;
  };

  const open = (key: string) => {
    if (key === latest.current.activeKey) return;
    navigateToTab(navigate, key);
  };

  // The only tab, an empty draft, has nothing to close into.
  const soleBlankTab = items.length === 1 && items[0]!.kind === "draft" && !items[0]!.hasContent;
  const canClose = (item: TabItem) => !(soleBlankTab && item.key === items[0]!.key);

  const close = (closing: readonly TabItem[], options: { settle?: boolean } = {}) => {
    const closable = closing.filter(canClose);
    if (closable.length === 0) return;
    const closingKeys = new Set(closable.map((item) => item.key));
    const current = latest.current;
    if (current.activeKey !== null && closingKeys.has(current.activeKey)) {
      const remaining = current.keys.filter(
        (key) => !closingKeys.has(key) || key === current.activeKey,
      );
      const next = neighborKey(remaining, current.activeKey);
      if (next) navigateToTab(navigate, next);
      // The last tab closed: a fresh draft takes its place, as a blank tab.
      else startNewThread({ shiftKey: true });
    }
    for (const item of closable) {
      if (item.kind === "draft") {
        releaseComposerDraftUploads(item.draftId);
        clearDraftThread(item.draftId);
      }
    }
    useWorkspaceTabsStore.getState().closeTabs([...closingKeys]);
    if (!options.settle) return;
    for (const item of closable) {
      if (item.kind !== "thread") continue;
      void settleThread(item.ref).then((result) => {
        if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          toastManager.add({
            type: "error",
            title: m(msg("Could not settle the thread")),
            description:
              error instanceof Error ? error.message : m(msg("Settling the thread failed.")),
          });
        }
      });
    }
  };

  // Batch closes put threads away but never throw out unsent drafts with text in them.
  const batchFor = (key: string | null, side: "others" | "left" | "right" | "all") => {
    const current = latest.current;
    const byKey = new Map(current.items.map((item) => [item.key, item]));
    return tabsToClose(current.keys, key, side, new Set(useWorkspaceTabsStore.getState().pinned))
      .map((candidate) => byKey.get(candidate)!)
      .filter((candidate) => candidate.kind === "thread" || !candidate.hasContent);
  };

  // A tab dropped onto the conversation opens there as a side chat, beside the current thread.
  const activeItem = items.find((item) => item.key === activeKey) ?? null;
  const canSplitInto = (item: TabItem) =>
    item.kind === "thread" &&
    activeItem?.kind === "thread" &&
    item.key !== activeItem.key &&
    item.ref.environmentId === activeItem.ref.environmentId;
  const splitIntoActive = (item: TabItem) => {
    if (item.kind !== "thread" || activeItem?.kind !== "thread" || !canSplitInto(item)) return;
    useRightPanelStore.getState().openThread(activeItem.ref, item.ref.threadId);
    useWorkspaceTabsStore.getState().closeTabs([item.key]);
  };
  const [splitHover, setSplitHover] = useState<{ key: string; over: boolean } | null>(null);

  // Inline rename, on the tab itself.
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const startRename = (ref: ScopedThreadRef) => {
    if (!readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope)) return;
    setRenamingKey(scopedThreadKey(ref));
  };
  const commitRename = (item: TabItem, title: string) => {
    setRenamingKey(null);
    if (item.kind !== "thread") return;
    const resolution = resolveRenameCommit({ title, originalTitle: item.thread.title });
    if (resolution.action === "reject-empty") {
      toastManager.add({ type: "warning", title: gt("Thread title cannot be empty") });
      return;
    }
    if (resolution.action === "noop") return;
    void updateThreadMetadata({
      environmentId: item.ref.environmentId,
      input: { threadId: item.ref.threadId, title: resolution.title },
    }).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: m(msg("Failed to rename thread")),
          description: error instanceof Error ? error.message : m(msg("An error occurred.")),
        });
      }
    });
  };
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);

  const { openMenu: openThreadMenu } = useThreadActionMenu({
    threadRef: null,
    projectCwd: null,
    onStartRename: startRename,
  });

  // A thread tab gets the sidebar row's whole menu, then the strip's own actions.
  const showMenu = (event: ReactMouseEvent, item: TabItem) => {
    event.preventDefault();
    event.stopPropagation();
    const api = readLocalApi();
    if (!api) return;
    const pinned = useWorkspaceTabsStore.getState().pinned.includes(item.key);
    const settlement =
      item.kind === "thread" &&
      serverConfigs.get(item.ref.environmentId)?.environment.capabilities.threadSettlement === true;
    const tabItems = [
      {
        id: "close",
        label: item.kind === "draft" ? gt("Discard draft") : gt("Close tab"),
        disabled: !canClose(item),
      },
      ...(settlement ? [{ id: "close-settle", label: gt("Close and settle") }] : []),
      { id: "pin", label: pinned ? gt("Unpin tab") : gt("Pin tab") },
      ...(canSplitInto(item) ? [{ id: "split", label: gt("Open beside the current thread") }] : []),
      {
        id: "close-others",
        label: gt("Close other tabs"),
        disabled: batchFor(item.key, "others").length === 0,
      },
      {
        id: "close-right",
        label: gt("Close tabs to the right"),
        disabled: batchFor(item.key, "right").length === 0,
      },
      {
        id: "close-left",
        label: gt("Close tabs to the left"),
        disabled: batchFor(item.key, "left").length === 0,
      },
      {
        id: "close-all",
        label: gt("Close all tabs"),
        disabled: batchFor(null, "all").length === 0,
      },
    ];
    const onTabAction = (action: string | null) => {
      if (action === "close") close([item]);
      if (action === "close-settle") close([item], { settle: true });
      if (action === "pin") useWorkspaceTabsStore.getState().togglePinned(item.key);
      if (action === "split") splitIntoActive(item);
      if (action === "close-others") close(batchFor(item.key, "others"));
      if (action === "close-right") close(batchFor(item.key, "right"));
      if (action === "close-left") close(batchFor(item.key, "left"));
      if (action === "close-all") close(batchFor(null, "all"));
    };
    const position = { x: event.clientX, y: event.clientY };
    if (item.kind === "draft") {
      void api.contextMenu.show(tabItems, position).then(onTabAction);
      return;
    }
    openThreadMenu(position, {
      threadRef: item.ref,
      projectCwd: projectByKey.get(item.projectKey)?.workspaceRoot ?? null,
      extraItems: tabItems,
      onExtra: onTabAction,
      canShareWithGuest: appAtomRegistry.get(canShareWithGuestAtom(item.ref.environmentId)),
    });
  };

  const showGroupMenu = (event: ReactMouseEvent, projectKey: string) => {
    event.preventDefault();
    event.stopPropagation();
    const api = readLocalApi();
    if (!api) return;
    const store = useWorkspaceTabsStore.getState();
    const groupItems = unpinnedItems.filter((item) => item.projectKey === projectKey);
    void api.contextMenu
      .show(
        [
          { id: "rename", label: gt("Rename group") },
          ...(store.groupLabels[projectKey]
            ? [{ id: "reset", label: gt("Use the project name") }]
            : []),
          {
            id: "collapse",
            label: store.collapsedGroups.includes(projectKey)
              ? gt("Expand group")
              : gt("Collapse group"),
          },
          { id: "close", label: gt("Close group") },
        ],
        { x: event.clientX, y: event.clientY },
      )
      .then((action) => {
        if (action === "rename") setRenamingGroup(projectKey);
        if (action === "reset") store.setGroupLabel(projectKey, null);
        if (action === "collapse") store.toggleGroupCollapsed(projectKey);
        if (action === "close") {
          close(groupItems.filter((item) => item.kind === "thread" || !item.hasContent));
        }
      });
  };

  // Keyboard: the strip owns new, close, cycling, Mod+1..9 and back/forward
  // while it shows. Capture runs ahead of the chat's and sidebar's own handlers.
  const commandsRef = useRef({ close, batchFor, open, startNewThread, threadByKey });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the latest handlers to a ref the keyboard scope reads
  useLayoutEffect(() => {
    commandsRef.current = { close, batchFor, open, startNewThread, threadByKey };
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the strip's keyboard commands for as long as it is mounted
  useEffect(() => {
    const consume = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const go = (event: KeyboardEvent, key: string | null) => {
      consume(event);
      if (key !== null) commandsRef.current.open(key);
    };
    const jumpHandlers = Object.fromEntries(
      Array.from({ length: 9 }, (_, index) => [
        `thread.jump.${index + 1}`,
        (event: KeyboardEvent) => go(event, tabForJump(latest.current.keys, index)),
      ]),
    );
    const step = (event: KeyboardEvent, delta: 1 | -1) => {
      consume(event);
      const key = useWorkspaceTabsStore.getState().step(delta);
      if (key !== null) navigateToTab(navigate, key);
    };
    return registerCommands(
      {
        ...jumpHandlers,
        "tab.new": (event) => {
          consume(event);
          commandsRef.current.startNewThread({ shiftKey: true });
        },
        "tab.close": (event) => {
          const current = latest.current;
          const item = current.items.find((candidate) => candidate.key === current.activeKey);
          if (!item) return false;
          consume(event);
          commandsRef.current.close([item]);
        },
        "tab.closeAll": (event) => {
          consume(event);
          commandsRef.current.close(commandsRef.current.batchFor(null, "all"));
        },
        "tab.next": (event) =>
          go(event, adjacentTab(latest.current.keys, latest.current.activeKey, 1)),
        "tab.previous": (event) =>
          go(event, adjacentTab(latest.current.keys, latest.current.activeKey, -1)),
        "thread.next": (event) =>
          go(event, adjacentTab(latest.current.keys, latest.current.activeKey, 1)),
        "thread.previous": (event) =>
          go(event, adjacentTab(latest.current.keys, latest.current.activeKey, -1)),
        "tab.reopenClosed": (event) => {
          const key = useWorkspaceTabsStore.getState().popClosed((candidate) => {
            const ref = parseScopedThreadKey(candidate);
            return (
              ref !== null && commandsRef.current.threadByKey.get(candidate)?.archivedAt === null
            );
          });
          if (key === null) return false;
          consume(event);
          useWorkspaceTabsStore.getState().openTab(key);
          navigateToTab(navigate, key);
        },
        "navigation.back": (event) => step(event, -1),
        "navigation.forward": (event) => step(event, 1),
      },
      {
        capture: true,
        when: (event) =>
          !isCommandPaletteOpen() &&
          !isAppModalPage(router.state.location.pathname) &&
          !(event.target instanceof Element && event.target.closest("[data-keybinding-capture]")),
        context: () => ({
          ...threadShortcutContext(
            resolveThreadRouteRef(router.state.matches.at(-1)?.params ?? {}),
          ),
          workspaceTabs: true,
          rightPanelFocus: isRightPanelFocused(),
        }),
      },
    );
  }, [commandsRef, latest, navigate, router]);

  const { entries, setTabNode, widthOf, finishMotion } = useTabMotion(items);
  const reorder = useTabReorder(
    keys,
    (next) => {
      const store = useWorkspaceTabsStore.getState();
      store.setOrder(applyVisibleOrder(store.open, next));
    },
    {
      canDragOut: (key) => {
        const item = latest.current.items.find((candidate) => candidate.key === key);
        return item !== undefined && canSplitInto(item);
      },
      onHover: (key, point) => {
        if (point === null) {
          setSplitHover(null);
          return;
        }
        const rect = conversationRect();
        const over =
          rect !== null &&
          point.x >= rect.left &&
          point.x <= rect.right &&
          point.y >= rect.top &&
          point.y <= rect.bottom;
        setSplitHover((current) =>
          current?.key === key && current.over === over ? current : { key, over },
        );
      },
      onDrop: (key, point) => {
        const item = latest.current.items.find((candidate) => candidate.key === key);
        const rect = conversationRect();
        if (
          !item ||
          rect === null ||
          point.x < rect.left ||
          point.x > rect.right ||
          point.y < rect.top ||
          point.y > rect.bottom
        ) {
          return false;
        }
        splitIntoActive(item);
        return true;
      },
    },
  );

  // Overflow: the wheel scrolls sideways and edge buttons show only toward hidden tabs.
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes the strip's scroll, size and children before paint to show the overflow buttons
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const updateOverflow = () => {
      rememberedScrollLeft = strip.scrollLeft;
      const max = strip.scrollWidth - strip.clientWidth;
      const next =
        max <= 1
          ? { left: false, right: false }
          : { left: strip.scrollLeft > 1, right: strip.scrollLeft < max - 1 };
      setOverflow((current) =>
        current.left === next.left && current.right === next.right ? current : next,
      );
    };
    strip.scrollLeft = rememberedScrollLeft;
    updateOverflow();
    strip.addEventListener("scroll", updateOverflow, { passive: true });
    // Tabs coming and going change the scroll width, not the strip's size, and
    // a closing tab only finishes giving its width back when its fold ends.
    strip.addEventListener("transitionend", updateOverflow);
    const tabChanges = new MutationObserver(updateOverflow);
    tabChanges.observe(strip, { childList: true });
    const stopObserving = observeResize(strip, updateOverflow);
    return () => {
      strip.removeEventListener("scroll", updateOverflow);
      strip.removeEventListener("transitionend", updateOverflow);
      tabChanges.disconnect();
      stopObserving();
    };
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the strip's DOM so the active tab is visible after it changes
  useEffect(() => {
    if (reorder.draggingKey || activeKey === null) return;
    stripRef.current
      ?.querySelector<HTMLElement>("[data-tab-active]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeKey, reorder.draggingKey]);
  const scrollStrip = (direction: -1 | 1) => {
    const strip = stripRef.current;
    if (!strip) return;
    strip.scrollBy({
      left: direction * Math.max(strip.clientWidth * 0.6, 112),
      behavior: "smooth",
    });
  };

  const splitTarget = splitHover ? conversationRect() : null;

  return (
    <div
      className="relative h-full min-w-0 flex-1 overflow-hidden"
      data-thread-tab-strip=""
      onWheel={(event) => {
        const strip = stripRef.current;
        if (!strip || strip.scrollWidth <= strip.clientWidth) return;
        if (event.deltaX === 0 && event.deltaY !== 0) strip.scrollLeft += event.deltaY;
      }}
    >
      {overflow.left ? <ScrollButton side="left" onClick={() => scrollStrip(-1)} /> : null}
      {overflow.right ? <ScrollButton side="right" onClick={() => scrollStrip(1)} /> : null}
      <div
        ref={stripRef}
        role="tablist"
        aria-label={gt("Threads")}
        className="flex h-full min-w-0 cursor-default items-center gap-0.5 overflow-x-auto overflow-y-hidden overscroll-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {entries.map((entry) => {
          const item = entry.item;
          const moving = entry.closing || entry.opening;
          const pinned = pinnedSet.has(item.key);
          const run = !entry.closing ? runStartByKey.get(item.key) : undefined;
          const project = projectByKey.get(item.projectKey) ?? null;
          const chip = run ? (
            <GroupChip
              project={projectByKey.get(run.projectKey) ?? null}
              label={groupLabels[run.projectKey] ?? null}
              collapsed={collapsedSet.has(run.projectKey)}
              count={run.items.length}
              renaming={renamingGroup === run.projectKey}
              onToggle={() => useWorkspaceTabsStore.getState().toggleGroupCollapsed(run.projectKey)}
              onContextMenu={(event) => showGroupMenu(event, run.projectKey)}
              onCommitRename={(label) => {
                setRenamingGroup(null);
                useWorkspaceTabsStore.getState().setGroupLabel(run.projectKey, label);
              }}
              onCancelRename={() => setRenamingGroup(null)}
            />
          ) : null;
          const slot = (
            <div
              ref={entry.closing ? undefined : (node) => setTabNode(entry.key, node)}
              className={cn(
                "relative flex h-full items-center [-webkit-app-region:no-drag]",
                moving
                  ? "w-full min-w-0 overflow-hidden"
                  : pinned
                    ? "w-9 shrink-0"
                    : "min-w-28 max-w-60 flex-1 basis-0",
              )}
            >
              <ThreadTab
                item={item}
                project={project}
                provider={
                  item.kind === "thread"
                    ? (providerEntriesByEnvironment
                        .get(item.ref.environmentId)
                        ?.get(
                          item.thread.runtime?.providerInstanceId ??
                            item.thread.modelSelection.instanceId,
                        ) ?? null)
                    : null
                }
                status={statusOf(item)}
                jumpLabel={entry.closing ? null : jumpLabelFor(keys.indexOf(item.key))}
                active={!entry.closing && item.key === activeKey}
                pinned={pinned}
                closable={!entry.closing && !pinned && canClose(item)}
                draggable={!entry.closing && keys.length > 1}
                renaming={!entry.closing && renamingKey === item.key}
                itemRef={entry.closing ? undefined : (node) => reorder.setItemRef(item.key, node)}
                onPointerDown={(event) => reorder.onItemPointerDown(item.key, event)}
                onSelect={() => {
                  if (!reorder.consumeClick()) open(item.key);
                }}
                onStartRename={() => {
                  if (item.kind === "thread") startRename(item.ref);
                }}
                onCommitRename={(title) => commitRename(item, title)}
                onCancelRename={() => setRenamingKey(null)}
                onClose={() => close([item])}
                onContextMenu={(event) => showMenu(event, item)}
              />
            </div>
          );
          const body = moving ? (
            <TabMotionSlot
              phase={entry.closing ? "closing" : "opening"}
              readWidth={() => widthOf(entry.key)}
              onFinish={() => finishMotion(entry.key)}
            >
              {slot}
            </TabMotionSlot>
          ) : (
            <div className="contents">{slot}</div>
          );
          return (
            <Fragment key={entry.key}>
              {chip}
              {body}
            </Fragment>
          );
        })}
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={gt("New thread")}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => startNewThread()}
                className="ml-0.5 grid size-7.5 shrink-0 place-items-center rounded-md text-muted-foreground opacity-65 hover:bg-foreground/6 hover:text-foreground hover:opacity-100 [-webkit-app-region:no-drag] dark:hover:bg-foreground/10"
              >
                <PlusIcon className="size-4" aria-hidden />
              </button>
            }
          />
          <TooltipPopup side="bottom">{gt("New thread")}</TooltipPopup>
        </Tooltip>
      </div>
      {splitHover && splitTarget
        ? createPortal(
            <div
              aria-hidden
              className={cn(
                "pointer-events-none fixed z-50 flex items-center justify-end rounded-xl border-2 border-dashed p-4 transition-colors duration-120",
                splitHover.over
                  ? "border-foreground/40 bg-foreground/8"
                  : "border-foreground/15 bg-transparent",
              )}
              style={{
                left: splitTarget.left + splitTarget.width / 2,
                top: splitTarget.top + 8,
                width: splitTarget.width / 2 - 8,
                height: splitTarget.height - 16,
              }}
            >
              <span className="flex items-center gap-1.5 rounded-md bg-background/80 px-2 py-1 text-xs text-foreground/80 backdrop-blur-xl">
                <Columns2Icon className="size-3.5" aria-hidden />
                {gt("Open beside")}
              </span>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function readWorkspaceTabsSeed(keys: readonly string[]) {
  useWorkspaceTabsStore.getState().seed(keys);
}

function ScrollButton({ side, onClick }: { side: "left" | "right"; onClick: () => void }) {
  const gt = useGT();
  return (
    <button
      type="button"
      aria-label={side === "left" ? gt("Scroll tabs left") : gt("Scroll tabs right")}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClick}
      className={cn(
        "absolute top-1/2 z-40 grid size-6.5 -translate-y-1/2 place-items-center rounded-md bg-foreground/10 text-foreground/70 backdrop-blur-xl hover:bg-foreground/15 hover:text-foreground",
        side === "left" ? "left-1" : "right-1",
      )}
    >
      {side === "left" ? (
        <ChevronLeftIcon className="size-3.5" strokeWidth={1.75} />
      ) : (
        <ChevronRightIcon className="size-3.5" strokeWidth={1.75} />
      )}
    </button>
  );
}

/** The chip in front of a project's run of tabs: click folds the run, right-click renames it. */
function GroupChip({
  project,
  label,
  collapsed,
  count,
  renaming,
  onToggle,
  onContextMenu,
  onCommitRename,
  onCancelRename,
}: {
  project: EnvironmentProject | null;
  label: string | null;
  collapsed: boolean;
  count: number;
  renaming: boolean;
  onToggle: () => void;
  onContextMenu: (event: ReactMouseEvent) => void;
  onCommitRename: (label: string) => void;
  onCancelRename: () => void;
}) {
  const gt = useGT();
  const name = label ?? project?.title ?? gt("No project");
  const committedRef = useRef(false);
  if (renaming) {
    return (
      <div className="flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-foreground/6 px-2 [-webkit-app-region:no-drag] dark:bg-foreground/10">
        {project ? <ProjectFavicon project={project} className="size-3 shrink-0" /> : null}
        <input
          autoFocus
          aria-label={gt("Group name")}
          className="w-28 bg-transparent text-2xs font-medium text-foreground outline-none"
          defaultValue={name}
          onFocus={(event) => {
            committedRef.current = false;
            event.currentTarget.select();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              committedRef.current = true;
              onCommitRename(event.currentTarget.value);
            } else if (event.key === "Escape") {
              committedRef.current = true;
              onCancelRename();
            }
          }}
          onBlur={(event) => {
            if (!committedRef.current) onCommitRename(event.currentTarget.value);
          }}
        />
      </div>
    );
  }
  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      aria-label={
        collapsed
          ? gt("Expand {name} group, {count} tabs", { name, count })
          : gt("Collapse {name} group", { name })
      }
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onToggle}
      onContextMenu={onContextMenu}
      className="ml-1 flex h-6 max-w-36 shrink-0 items-center gap-1 rounded-full bg-foreground/5 py-0.5 pr-2 pl-1.5 text-3xs font-medium text-foreground/60 hover:bg-foreground/10 hover:text-foreground [-webkit-app-region:no-drag]"
    >
      {project ? <ProjectFavicon project={project} className="size-3 shrink-0" /> : null}
      <span className="min-w-0 truncate">{name}</span>
      {collapsed ? (
        <span className="rounded-full bg-foreground/10 px-1 tabular-nums">{count}</span>
      ) : null}
      <ChevronDownIcon
        className={cn("size-3 shrink-0 transition-transform", collapsed && "-rotate-90")}
        strokeWidth={1.75}
        aria-hidden
      />
    </button>
  );
}

// The braille spinner a busy tab shows in place of its provider icon.
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function TabSpinner() {
  const [frame, setFrame] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- interval timer that advances the spinner frame unless reduced motion is on
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(
      () => setFrame((current) => (current + 1) % SPINNER_FRAMES.length),
      80,
    );
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="inline-block w-3.5 select-none text-center text-2xs leading-none text-status-working">
      {SPINNER_FRAMES[frame]}
    </span>
  );
}

/** Status takes the provider icon's place: a spinner while working, a check when done. */
function TabLeadingIcon({
  item,
  provider,
  status,
  active,
}: {
  item: TabItem;
  provider: ProviderInstanceEntry | null;
  status: TabStatus | null;
  active: boolean;
}) {
  const dim = active ? "" : "opacity-55";
  const icon =
    status?.kind === "working" || status?.kind === "preparing" ? (
      <TabSpinner />
    ) : status?.kind === "done" ? (
      <CircleCheckIcon className="size-3.5 text-status-done" strokeWidth={2} />
    ) : status?.kind === "approval" ? (
      <ShieldQuestionIcon className="size-3.5 text-status-approval" strokeWidth={2} />
    ) : status?.kind === "input" ? (
      <MessageCircleQuestionIcon className="size-3.5 text-status-input" strokeWidth={2} />
    ) : status?.kind === "request" ? (
      <UserRoundIcon className="size-3.5 text-guest-foreground" strokeWidth={2} />
    ) : status?.kind === "failed" ? (
      <CircleAlertIcon className="size-3.5 text-status-failed" strokeWidth={2} />
    ) : status?.kind === "limited" ? (
      <CircleAlertIcon className="size-3.5 text-warning" strokeWidth={2} />
    ) : item.kind === "draft" ? (
      <SquarePenIcon className={cn("size-3.5", dim)} strokeWidth={1.75} />
    ) : provider ? (
      <span className={dim}>
        <ProviderInstanceIcon
          driverKind={provider.driverKind}
          displayName={provider.displayName}
          iconClassName="size-3.5"
        />
      </span>
    ) : (
      <TerminalIcon className={cn("size-3.5", dim)} strokeWidth={1.75} />
    );
  return <span className="grid size-3.5 shrink-0 place-items-center">{icon}</span>;
}

/** Hover card: what the sidebar row's card says, from the tab. */
function TabHoverCard({
  item,
  project,
  provider,
  status,
  pinned,
}: {
  item: TabItem;
  project: EnvironmentProject | null;
  provider: ProviderInstanceEntry | null;
  status: TabStatus | null;
  pinned: boolean;
}) {
  const gt = useGT();
  const thread = item.kind === "thread" ? item.thread : null;
  const supportsMultiplePullRequests = useSupportsMultiplePullRequests(
    thread?.environmentId ?? null,
  );
  const model = thread
    ? provider?.models.find((candidate) => candidate.slug === thread.modelSelection.model)
    : undefined;
  const modelLabel = thread
    ? model
      ? getTriggerDisplayModelName(model, provider?.driverKind)
      : thread.modelSelection.model
    : null;
  return (
    <ThreadHoverCardPopup side="bottom" align="start" sideOffset={6}>
      <ThreadHoverCard
        title={item.kind === "draft" ? item.title : item.thread.title}
        footer={
          thread && supportsMultiplePullRequests && thread.pullRequests.length > 0 ? (
            <div className="border-t border-border/60 pt-2 pl-0.5 text-xs text-muted-foreground">
              <ThreadPullRequestsMiniList pullRequests={thread.pullRequests} />
            </div>
          ) : null
        }
      >
        {project ? (
          <div className="flex min-w-0 items-center gap-2">
            <ProjectFavicon project={project} className="size-3 shrink-0" />
            <div className="min-w-0 truncate text-foreground/75">{project.title}</div>
          </div>
        ) : null}
        {thread?.branch ? (
          <div className="flex min-w-0 items-center gap-2">
            <GitBranchIcon className="size-3 shrink-0 stroke-muted-foreground" />
            <div className="min-w-0 truncate text-foreground/75">{thread.branch}</div>
          </div>
        ) : null}
        {thread?.linkOrigin ? (
          <div className="flex min-w-0 items-center gap-2">
            <Link2Icon className="size-3 shrink-0 stroke-muted-foreground" />
            <div className="min-w-0 truncate text-foreground/75">
              {gt("From {label} via a linked environment", { label: thread.linkOrigin.label })}
            </div>
          </div>
        ) : null}
        {provider && modelLabel ? (
          <div className="flex min-w-0 items-center gap-2">
            <ProviderInstanceIcon
              driverKind={provider.driverKind}
              displayName={provider.displayName}
              iconClassName="size-3 shrink-0 grayscale opacity-60"
            />
            <div className="min-w-0 truncate text-foreground/75">
              {modelLabel} · {provider.displayName}
            </div>
          </div>
        ) : null}
        {status ? (
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-full",
                (status.kind === "working" || status.kind === "preparing") && "bg-status-working",
                status.kind === "done" && "bg-status-done",
                status.kind === "approval" && "bg-status-approval",
                status.kind === "input" && "bg-status-input",
                status.kind === "request" && "bg-guest",
                status.kind === "failed" && "bg-status-failed",
                (status.kind === "limited" || status.kind === "waiting") && "bg-warning",
              )}
            />
            <div className="min-w-0 truncate text-foreground/75">{status.label}</div>
          </div>
        ) : null}
        {pinned ? (
          <div className="flex min-w-0 items-center gap-2">
            <PinIcon className="size-3 shrink-0 stroke-muted-foreground" />
            <div className="text-foreground/75">{gt("Pinned tab")}</div>
          </div>
        ) : null}
        {item.kind === "draft" ? (
          <div className="text-foreground/75">{gt("Unsent draft")}</div>
        ) : null}
      </ThreadHoverCard>
    </ThreadHoverCardPopup>
  );
}

function ThreadTab({
  item,
  project,
  provider,
  status,
  jumpLabel,
  active,
  pinned,
  closable,
  draggable,
  renaming,
  itemRef,
  onPointerDown,
  onSelect,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onClose,
  onContextMenu,
}: {
  item: TabItem;
  project: EnvironmentProject | null;
  provider: ProviderInstanceEntry | null;
  status: TabStatus | null;
  jumpLabel: string | null;
  active: boolean;
  pinned: boolean;
  closable: boolean;
  draggable: boolean;
  renaming: boolean;
  itemRef: ((node: HTMLDivElement | null) => void) | undefined;
  onPointerDown: (event: ReactPointerEvent) => void;
  onSelect: () => void;
  onStartRename: () => void;
  onCommitRename: (title: string) => void;
  onCancelRename: () => void;
  onClose: () => void;
  onContextMenu: (event: ReactMouseEvent) => void;
}) {
  const gt = useGT();
  const title = item.kind === "draft" ? item.title : item.thread.title;
  // Wide tabs carry a second line: the project, then the status.
  const meta = [project?.title, status?.label].filter(Boolean).join(" · ");
  const leadingIcon = (
    <TabLeadingIcon item={item} provider={provider} status={status} active={active} />
  );
  const committedRef = useRef(false);
  const onRenameKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      committedRef.current = true;
      onCommitRename(event.currentTarget.value);
    } else if (event.key === "Escape") {
      committedRef.current = true;
      onCancelRename();
    }
  };
  return (
    <div
      ref={itemRef}
      className="reorder-item tab-motion group/tab @container relative flex h-full w-full min-w-0 touch-none items-center"
      data-tab-active={active || undefined}
      data-tab-pinned={pinned || undefined}
      onContextMenu={onContextMenu}
      onMouseDown={(event) => {
        // A middle press would otherwise start autoscroll.
        if (event.button === 1) event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button !== 1 || !closable) return;
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || renaming || !draggable) return;
        if ((event.target as HTMLElement).closest("[data-no-drag]")) return;
        onPointerDown(event);
      }}
    >
      {renaming ? (
        <div className="flex h-7.5 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-foreground/6 px-2 pr-7 dark:bg-foreground/10">
          {leadingIcon}
          <input
            autoFocus
            aria-label={gt("Thread title")}
            data-no-drag
            className="min-w-0 flex-1 bg-transparent text-tab text-foreground outline-none"
            defaultValue={title}
            onFocus={(event) => {
              committedRef.current = false;
              event.currentTarget.select();
            }}
            onKeyDown={onRenameKeyDown}
            onBlur={(event) => {
              if (!committedRef.current) onCommitRename(event.currentTarget.value);
            }}
          />
        </div>
      ) : (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={status ? `${title}, ${status.label}` : title}
                onClick={onSelect}
                onDoubleClick={() => {
                  if (item.kind === "thread") onStartRename();
                }}
                className={cn(
                  "relative flex h-7.5 min-w-0 flex-1 cursor-default items-center gap-1.5 rounded-md text-left",
                  pinned ? "justify-center px-0" : closable ? "px-2 pr-7" : "px-2 pr-2.5",
                  active
                    ? "bg-foreground/6 text-foreground dark:bg-foreground/10"
                    : "text-foreground/50 hover:bg-foreground/5 hover:text-foreground",
                )}
              />
            }
          >
            {leadingIcon}
            {pinned ? null : (
              <span className="flex min-w-0 flex-1 flex-col justify-center">
                <TabLabel
                  className={cn(
                    "leading-tight",
                    item.kind === "draft" && "italic",
                    meta ? "text-tab @min-[11rem]:text-2xs @min-[11rem]:font-medium" : "text-tab",
                  )}
                >
                  {title}
                </TabLabel>
                {meta ? (
                  <TabLabel className="hidden text-3xs leading-tight text-foreground/45 @min-[11rem]:block">
                    {meta}
                  </TabLabel>
                ) : null}
              </span>
            )}
          </TooltipTrigger>
          <TabHoverCard
            item={item}
            project={project}
            provider={provider}
            status={status}
            pinned={pinned}
          />
        </Tooltip>
      )}
      {jumpLabel ? (
        <span className="pointer-events-none absolute right-1 top-1/2 z-10 -translate-y-1/2">
          <JumpHintBadge label={jumpLabel} />
        </span>
      ) : null}
      {closable && !jumpLabel ? (
        <button
          type="button"
          aria-label={item.kind === "draft" ? gt("Discard draft") : gt("Close {title}", { title })}
          data-no-drag
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onClose();
          }}
          className="absolute right-1 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded text-foreground/50 opacity-0 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 group-hover/tab:opacity-100"
        >
          <XIcon className="size-3" strokeWidth={1.75} />
        </button>
      ) : null}
    </div>
  );
}
