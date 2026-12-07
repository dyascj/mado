import { useEffect, useRef, useSyncExternalStore } from "react";

import { ASCII_OCEAN_FONT, startAsciiOcean } from "./asciiOcean";
import { startAsciiScene } from "./asciiScene";
import { ASCII_BACKGROUND_SLOT, getGlassState, subscribeGlassState } from "./glassAppearance";
import fontUrl from "./thmanyahSerifTextMedium.woff2?url";

let fontAdded = false;

/** Background 0: the ASCII ocean or a chosen scene, behind the chat pane while it's the one showing. */
export function AsciiOceanBackground() {
  const scene = useSyncExternalStore(
    subscribeGlassState,
    () => {
      const { backgroundSlot, appearance } = getGlassState();
      return backgroundSlot === ASCII_BACKGROUND_SLOT ? appearance.asciiScene : null;
    },
    () => null,
  );
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs the ASCII animation on the canvas while it is the showing background
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!scene || !canvas) return;
    if (scene !== "ocean") return startAsciiScene(canvas, scene);
    if (!fontAdded) {
      fontAdded = true;
      document.fonts.add(new FontFace("Thmanyah Serif Text", `url(${fontUrl})`, { weight: "500" }));
    }
    return startAsciiOcean(canvas);
  }, [scene]);

  if (!scene) return null;
  // A fresh canvas per scene: the ocean and the scenes keep different contexts and sizes.
  return (
    <canvas
      key={scene}
      ref={canvasRef}
      aria-hidden
      className="ascii-ocean-background"
      data-ascii-scene={scene === "ocean" ? undefined : scene}
      style={{ fontFamily: ASCII_OCEAN_FONT }}
    />
  );
}
