import { observeResize } from "../lib/observeResize";

// The "scenes" pieces from ascii.rest (MIT, github.com/bas3line/ascii), with
// their types stripped. Each is a 200x100 halftone of " ·•●" at 15 fps that
// writes one palette index a cell into env.color. Only the chosen one loads.

interface SceneModule {
  readonly meta: {
    readonly palette: readonly string[];
    readonly fps: number;
    readonly still?: number;
  };
  readonly default: () => (t: number, env: { color: Uint8Array }) => string;
}

const DIR = "./asciiScenes/";
const loaders = import.meta.glob<SceneModule>("./asciiScenes/*.js");

export const ASCII_SCENES: readonly string[] = Object.keys(loaders).map((path) =>
  path.slice(DIR.length, -".js".length),
);

/** "kyoto-dusk" reads "Kyoto dusk". */
export const asciiSceneLabel = (scene: string) => {
  const words = scene.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const COLS = 200;
const ROWS = 100;
const TAU = Math.PI * 2;
// Dot radius per glyph, in cells: the square root of the piece's cover (0.3, 0.6, 1).
const RADIUS: Record<string, number> = { "·": 0.27, "•": 0.39, "●": 0.5 };

/**
 * Plays a scene on the canvas, cropped to cover it. Like the ocean, it pauses
 * while hidden or the window is in the background, and holds a still under
 * reduced motion.
 */
export function startAsciiScene(canvas: HTMLCanvasElement, scene: string): () => void {
  const context = canvas.getContext("2d");
  const load = loaders[`${DIR}${scene}.js`];
  if (!context || !load) return () => {};
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const color = new Uint8Array(COLS * ROWS);
  let piece: { frame: ReturnType<SceneModule["default"]>; meta: SceneModule["meta"] } | null = null;
  let raf = 0;
  let last = 0;
  let time = 0;
  let visible = true;
  let windowActive = !document.hidden && document.hasFocus();
  let disposed = false;
  let blurTimer: ReturnType<typeof setTimeout> | undefined;

  const draw = () => {
    if (!piece) return;
    const text = piece.frame(time, { color });
    const { width, height } = canvas;
    const cell = Math.max(width / COLS, height / ROWS);
    const left = (width - cell * COLS) / 2;
    const top = (height - cell * ROWS) / 2;
    const paths = piece.meta.palette.map(() => new Path2D());
    for (let row = 0; row < ROWS; row++) {
      const y = top + (row + 0.5) * cell;
      if (y + cell < 0 || y - cell > height) continue;
      for (let col = 0; col < COLS; col++) {
        const radius = RADIUS[text[row * (COLS + 1) + col]!];
        if (radius === undefined) continue;
        const path = paths[color[row * COLS + col]!];
        if (!path) continue;
        const x = left + (col + 0.5) * cell;
        const r = radius * cell;
        path.moveTo(x + r, y);
        path.arc(x, y, r, 0, TAU);
      }
    }
    context.clearRect(0, 0, width, height);
    piece.meta.palette.forEach((fill, index) => {
      context.fillStyle = fill;
      context.fill(paths[index]!);
    });
  };
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!piece || now - last < 1000 / piece.meta.fps - 2) return;
    time += Math.min(0.1, (now - last) / 1000);
    last = now;
    draw();
  };
  const schedule = () => {
    cancelAnimationFrame(raf);
    if (disposed || !piece) return;
    if (reducedMotion.matches) {
      time = piece.meta.still ?? 0;
      draw();
      return;
    }
    if (!visible || !windowActive) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * scale);
    canvas.height = Math.round(rect.height * scale);
    draw(); // resizing clears the canvas
  };
  const syncWindowActive = () => {
    clearTimeout(blurTimer);
    // Focus moving into an embedded frame still counts as this window.
    windowActive = !document.hidden && document.hasFocus();
    schedule();
  };

  const stopObservingResize = observeResize(canvas, resize);
  const intersectionObserver = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? true;
    schedule();
  });
  intersectionObserver.observe(canvas);
  reducedMotion.addEventListener("change", schedule);
  const onWindowBlur = () => {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(syncWindowActive, 0);
  };
  window.addEventListener("blur", onWindowBlur);
  window.addEventListener("focus", syncWindowActive);
  document.addEventListener("visibilitychange", syncWindowActive);
  void load()
    .then((module) => {
      if (disposed) return;
      piece = { frame: module.default(), meta: module.meta };
      resize();
      schedule();
    })
    .catch((error: unknown) => console.error("Could not load the ASCII scene.", error));

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    stopObservingResize();
    intersectionObserver.disconnect();
    reducedMotion.removeEventListener("change", schedule);
    window.removeEventListener("blur", onWindowBlur);
    window.removeEventListener("focus", syncWindowActive);
    document.removeEventListener("visibilitychange", syncWindowActive);
    clearTimeout(blurTimer);
  };
}
