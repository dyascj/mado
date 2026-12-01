import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import { navigateToTab, useWorkspaceTabsStore } from "../tabs/workspaceTabsStore";
import { Button } from "../ui/button";

/**
 * Back and forward through the tabs you visited, like a browser: the order
 * you looked at them, not the order they sit in the strip.
 */
export function HistoryNavButtons() {
  const gt = useGT();
  const navigate = useNavigate();
  const canGoBack = useWorkspaceTabsStore((state) => state.history.index > 0);
  const canGoForward = useWorkspaceTabsStore(
    (state) => state.history.index < state.history.entries.length - 1,
  );
  const step = (delta: 1 | -1) => {
    const key = useWorkspaceTabsStore.getState().step(delta);
    if (key !== null) navigateToTab(navigate, key);
  };
  return (
    <div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={gt("Back")}
        disabled={!canGoBack}
        onClick={() => step(-1)}
      >
        <ChevronLeftIcon />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={gt("Forward")}
        disabled={!canGoForward}
        onClick={() => step(1)}
      >
        <ChevronRightIcon />
      </Button>
    </div>
  );
}
