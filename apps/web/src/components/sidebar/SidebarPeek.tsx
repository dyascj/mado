import { useGT } from "gt-react";
import { type ReactNode, useEffect, useState } from "react";

import { useSidebar } from "../ui/sidebar";

/** Rest on the expand button this long before the peek opens, so passing over it does nothing. */
const PEEK_OPEN_DELAY_MS = 300;
/** Grace before a peek tucks away once the pointer is on neither the button nor the peek. */
const PEEK_CLOSE_DELAY_MS = 180;

/** Open and close timing in plain closure state, so the document listeners bind once. */
function createPeekController(setOpen: (open: boolean) => void) {
  let timer: number | undefined;
  // Where the pending timer is heading, so repeated pointer moves never restart it.
  let heading = false;
  // Set by the panel's React handlers, which also see the menus it portals out.
  let pointerInPanel = false;
  let pressInside = false;
  const settle = (next: boolean, delayMs: number) => {
    if (heading === next) return;
    heading = next;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => setOpen(next), delayMs);
  };
  const closeNow = () => {
    window.clearTimeout(timer);
    heading = false;
    pointerInPanel = false;
    setOpen(false);
  };
  return {
    closeNow,
    pointerMoved(onTrigger: boolean) {
      if (onTrigger) settle(true, PEEK_OPEN_DELAY_MS);
      else if (!pointerInPanel) settle(false, PEEK_CLOSE_DELAY_MS);
    },
    panelEntered() {
      pointerInPanel = true;
      settle(true, 0);
    },
    panelLeft() {
      pointerInPanel = false;
      settle(false, PEEK_CLOSE_DELAY_MS);
    },
    panelPressed() {
      pressInside = true;
    },
    documentPressed() {
      if (!pressInside) closeNow();
      pressInside = false;
    },
  };
}

/**
 * Collapsed, the sidebar floats out as a card while the pointer rests on the expand button
 * ([data-sidebar-peek-trigger]), and tucks away once the pointer is on neither, on a press
 * outside, or on Escape. Keyboard users press the button, which opens the full sidebar.
 */
export function SidebarPeek({ children }: { children: ReactNode }) {
  const gt = useGT();
  const { isMobile, state } = useSidebar();
  const enabled = !isMobile && state === "collapsed";
  const [open, setOpen] = useState(false);
  // Stays mounted after closing until the fade out ends.
  const [present, setPresent] = useState(false);
  if (open && !present) setPresent(true);
  const [peek] = useState(() => createPeekController(setOpen));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- document pointer and key listeners that open and close the peek while the sidebar is collapsed
  useEffect(() => {
    if (!enabled) return;
    const onPointerMove = (event: PointerEvent) => {
      if (event.buttons !== 0) return; // a drag or a text selection passing by
      peek.pointerMoved(
        event.target instanceof Element &&
          event.target.closest("[data-sidebar-peek-trigger]") !== null,
      );
    };
    const onPointerDown = () => peek.documentPressed();
    const onKeyDown = (event: KeyboardEvent) => {
      // An open menu inside claims Escape first.
      if (event.key === "Escape" && !event.defaultPrevented) peek.closeNow();
    };
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    // Bubbling, so it runs after React's root listener has marked a press inside.
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      // Expanding or leaving desktop ends the peek, so collapsing again starts tucked away.
      peek.closeNow();
      setPresent(false);
    };
  }, [enabled, peek]);

  if (!enabled || !present) return null;
  return (
    <div
      data-app-sidebar=""
      data-sidebar="sidebar"
      data-sidebar-peek=""
      data-closing={open ? undefined : ""}
      role="navigation"
      aria-label={gt("Threads")}
      className="sidebar-peek fixed top-(--workspace-topbar-height) bottom-1.5 left-1.5 z-55 flex w-(--sidebar-width) flex-col text-sidebar-foreground"
      onPointerDownCapture={peek.panelPressed}
      onPointerEnter={peek.panelEntered}
      onPointerLeave={peek.panelLeft}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && !open) setPresent(false);
      }}
    >
      {children}
    </div>
  );
}
