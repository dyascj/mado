import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";
import { LayersIcon } from "lucide-react";
import { type ReactNode, useSyncExternalStore } from "react";

import { getGlassState, subscribeGlassState } from "../../glass/glassAppearance";
import { useSidebarProjectScope } from "../../hooks/useSidebarProjectGroups";
import { cn } from "../../lib/utils";
import { useProjects, useThreadShells } from "../../state/entities";
import { useUiStateStore } from "../../uiStateStore";
import { ProjectFavicon } from "../ProjectFavicon";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useWorkspaceTabsStore } from "./workspaceTabsStore";

export function useProjectRailEnabled(): boolean {
  return useSyncExternalStore(
    subscribeGlassState,
    () => getGlassState().appearance.projectRail,
    () => false,
  );
}

/**
 * A column of the projects you have open: picking one scopes the title bar
 * tabs and the sidebar to it, through the sidebar's own project filter. The
 * top button shows every project again.
 */
export function ProjectRail() {
  const gt = useGT();
  const { groups, scopedGroups } = useSidebarProjectScope();
  const setScope = useUiStateStore((store) => store.setSidebarProjectScopeKeys);
  const projects = useProjects();
  const threads = useThreadShells();
  const openTabs = useWorkspaceTabsStore((state) => state.open);

  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );
  // Open tabs per project group, for the count under each icon.
  const groupKeyByProjectKey = new Map(
    groups.flatMap((group) =>
      group.memberProjectRefs.map(
        (ref) => [`${ref.environmentId}:${ref.projectId}`, group.projectKey] as const,
      ),
    ),
  );
  const openKeySet = new Set(openTabs);
  const tabCountByGroup = new Map<string, number>();
  for (const thread of threads) {
    if (!openKeySet.has(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)))) continue;
    const groupKey = groupKeyByProjectKey.get(`${thread.environmentId}:${thread.projectId}`);
    if (groupKey) tabCountByGroup.set(groupKey, (tabCountByGroup.get(groupKey) ?? 0) + 1);
  }
  const selected = scopedGroups.length === 1 ? scopedGroups[0]!.projectKey : null;

  return (
    <nav
      aria-label={gt("Projects")}
      // Clears the title bar and window controls above the first icon.
      style={{ paddingTop: "calc(var(--workspace-topbar-height) + 4px)" }}
      className="flex h-full w-12 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-foreground/5 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <RailButton
        label={gt("All projects")}
        active={scopedGroups.length === 0}
        onClick={() => setScope([])}
      >
        <LayersIcon className="size-4" strokeWidth={1.75} aria-hidden />
      </RailButton>
      <div className="my-1 h-px w-6 shrink-0 bg-foreground/10" aria-hidden />
      {groups.map((group) => {
        const ref = group.memberProjectRefs[0];
        const project = ref ? projectByKey.get(`${ref.environmentId}:${ref.projectId}`) : undefined;
        const count = tabCountByGroup.get(group.projectKey) ?? 0;
        return (
          <RailButton
            key={group.projectKey}
            label={
              count > 0
                ? gt("{name}, {count, plural, one {{count} open tab} other {{count} open tabs}}", {
                    name: group.displayName,
                    count,
                  })
                : group.displayName
            }
            active={selected === group.projectKey}
            onClick={() => setScope(selected === group.projectKey ? [] : [group.projectKey])}
          >
            {project ? (
              <ProjectFavicon project={project} className="size-5" />
            ) : (
              <span className="text-xs font-semibold">
                {group.displayName.slice(0, 1).toUpperCase()}
              </span>
            )}
            {count > 0 ? (
              <span className="absolute -right-0.5 -bottom-0.5 min-w-3.5 rounded-full bg-foreground/15 px-1 text-center text-4xs leading-3.5 font-medium text-foreground/80 tabular-nums backdrop-blur-xl">
                {count}
              </span>
            ) : null}
          </RailButton>
        );
      })}
    </nav>
  );
}

function RailButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            aria-pressed={active}
            onClick={onClick}
            className={cn(
              "relative grid size-9 shrink-0 place-items-center rounded-lg text-foreground/60 transition-colors duration-120 ease-(--motion-ease-out) [-webkit-app-region:no-drag]",
              active
                ? "bg-foreground/10 text-foreground"
                : "hover:bg-foreground/5 hover:text-foreground",
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup side="right">{label}</TooltipPopup>
    </Tooltip>
  );
}
