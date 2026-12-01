import { workspaceAreaProps } from "../lib/workspaceFocus";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import {
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { isElectron } from "../env";
import { NoProjectsHero } from "../components/NoProjectsHero";
import { navigateToTab, readWorkspaceTabs } from "../components/tabs/workspaceTabsStore";
import { useComposerDraftStore } from "../composerDraftStore";
import { sortScopedProjectsForSidebar } from "../components/Sidebar.logic";
import { Button } from "../components/ui/button";
import { HostedEmptyState } from "../components/HostedEmptyState";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useScratchProject } from "../hooks/useScratchProject";
import {
  readProject,
  useAllEnvironmentShellsBootstrapped,
  useProjects,
  useVisibleThreadShells,
} from "../state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "../state/environments";

// Reopening the app shows the tab you left instead of a new draft, once per launch.
let launchRestoreChecked = false;

function ChatIndexRouteView() {
  const { authGateState } = Route.useRouteContext();
  const { environments, isReady } = useEnvironments();

  if (authGateState.status === "hosted-static") {
    if (!isReady) return null;
    if (environments.length === 0) return <HostedEmptyState />;
  }

  return <IndexDraftLanding />;
}

/**
 * Landing on the index route (Home) drops straight into the No project draft,
 * whose empty state carries the week's stats. Without No project threads it
 * opens a draft in the most recently active project, and falls back to an
 * add-project hero when no project exists yet.
 */
function IndexDraftLanding() {
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const handleNewThread = useNewThreadHandler();
  const router = useRouter();
  const navigate = useNavigate();
  // Read at effect time; this page can stay mounted while the router is already navigating away.
  const isStillOnIndex = useEffectEvent(() => router.state.location.pathname === "/");
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const scratchTarget = bootstrapped ? scratchEnvironmentId(primaryEnvironmentId) : null;
  const startedAttemptRef = useRef<number | null>(null);
  const [startState, setStartState] = useState({ failed: false, retryRequest: 0 });

  const mostRecentProject =
    sortScopedProjectsForSidebar(
      projects.filter((project) => project.archivedAt == null),
      threads,
      "updated_at",
    )[0] ?? null;
  const attempt = startState.retryRequest;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts a draft thread in the most recent project and navigates to it while still on the index
  useEffect(() => {
    if (!launchRestoreChecked) {
      if (!bootstrapped) return;
      launchRestoreChecked = true;
      const key = readWorkspaceTabs().lastActive;
      const restorable =
        key === null
          ? false
          : key.startsWith("draft:")
            ? useComposerDraftStore.getState().draftThreadsByThreadKey[key.slice(6)]?.promotedTo ==
                null &&
              useComposerDraftStore.getState().draftThreadsByThreadKey[key.slice(6)] !== undefined
            : threads.some(
                (thread) =>
                  thread.archivedAt === null &&
                  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)) === key,
              );
      if (key !== null && restorable && isStillOnIndex()) {
        navigateToTab(navigate, key, { replace: true });
        return;
      }
    }
    // Starting a draft after the user has left would replace the page they picked.
    if (
      (scratchTarget === null && mostRecentProject === null) ||
      startedAttemptRef.current === attempt ||
      !isStillOnIndex()
    ) {
      return;
    }
    // A project removed since this render is gone from the store; the next
    // render picks another one.
    if (
      scratchTarget === null &&
      mostRecentProject !== null &&
      readProject(scopeProjectRef(mostRecentProject.environmentId, mostRecentProject.id)) === null
    ) {
      return;
    }
    startedAttemptRef.current = attempt;
    void (async () => {
      const project =
        scratchTarget === null ? mostRecentProject : await openScratchProject(scratchTarget);
      if (project === null) throw new Error("No project to start a draft in.");
      return handleNewThread(scopeProjectRef(project.environmentId, project.id), {
        replace: true,
      });
    })()
      .then((opened) => {
        if (opened === null) {
          setStartState((state) => ({ ...state, retryRequest: state.retryRequest + 1 }));
        }
      })
      .catch(() => {
        setStartState((state) => ({ ...state, failed: true }));
      });
  }, [
    attempt,
    bootstrapped,
    handleNewThread,
    mostRecentProject,
    navigate,
    openScratchProject,
    scratchTarget,
    threads,
  ]);

  if (mostRecentProject !== null || scratchTarget !== null) {
    return startState.failed ? (
      <DraftStartError
        onRetry={() => {
          setStartState((state) => ({
            failed: false,
            retryRequest: state.retryRequest + 1,
          }));
        }}
      />
    ) : null;
  }
  // A pending environment cannot prove the workspace is empty.
  return bootstrapped ? <NoProjectsHero /> : null;
}

function DraftStartError({ onRetry }: { readonly onRetry: () => void }) {
  const gt = useGT();
  const contentArea = workspaceAreaProps("home", 1, gt("Home", { $context: "the home screen" }));
  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {isElectron ? <WorkspacePageHeader electron /> : null}
      <Empty className="flex-1">
        <EmptyHeader className="max-w-md">
          <EmptyTitle>
            <T>Couldn’t start a new thread</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>The project is still available. Try opening the draft again.</T>
          </EmptyDescription>
          <div className="mt-5 flex justify-center">
            <Button size="sm" onClick={onRetry}>
              <RefreshIcon size="md" />
              <T>Try again</T>
            </Button>
          </div>
        </EmptyHeader>
      </Empty>
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/")({
  component: ChatIndexRouteView,
});
