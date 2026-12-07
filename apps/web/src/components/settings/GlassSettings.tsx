import { useAtomValue } from "@effect/atom-react";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { ImagePlusIcon, PlusIcon } from "lucide-react";
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { isElectron } from "../../env";
import {
  BACKGROUND_EFFECTS,
  BACKGROUND_EFFECT_DESCRIPTIONS,
  BACKGROUND_EFFECT_LABELS,
  type BackgroundFocus,
  type ChatBackgroundScope,
  DEFAULT_BACKGROUND_FOCUS,
  DEFAULT_GLASS_APPEARANCE,
  GLASS_LIMITS,
  type GlassAppearance,
  getGlassState,
  globalBackgroundSourceKey,
  HAZE_STYLES,
  HAZE_STYLE_DESCRIPTIONS,
  HAZE_STYLE_LABELS,
  isBackgroundEffect,
  isHazeStyle,
  removeChatBackgroundImage,
  resetGlassAppearance,
  setChatBackgroundImage,
  addChatBackground,
  ASCII_BACKGROUND_SLOT,
  NO_BACKGROUND_SLOT,
  isAsciiScene,
  isBackgroundSlot,
  setChatBackgroundSlot,
  showingBackgroundFocus,
  subscribeGlassState,
  updateBackgroundFocus,
  updateGlassAppearance,
} from "../../glass/glassAppearance";
import { ASCII_SCENES, asciiSceneLabel } from "../../glass/asciiScene";
import { BackgroundVideo } from "../../glass/BackgroundVideo";
import { GradientBlurBackground } from "../../glass/GradientBlurBackground";
import { useFocalBackgroundRef } from "../../glass/focalPoint";
import { useBackgroundEffectUrl } from "../../glass/projectChatBackground";
import { IMAGE_ACCEPT } from "../../glass/imageStore";
import { shortcutLabelForCommand } from "../../keybindings";
import { m } from "../../i18n/messages";
import { isMacPlatform } from "../../lib/utils";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";

/* Appearance > Color, Translucency, and Chat background. */

function useGlassState() {
  return useSyncExternalStore(subscribeGlassState, getGlassState, getGlassState);
}

function ResetButton({ ariaLabel, keys }: { ariaLabel: string; keys: (keyof GlassAppearance)[] }) {
  const { appearance } = useGlassState();
  const changed = keys.some((key) => appearance[key] !== DEFAULT_GLASS_APPEARANCE[key]);
  return changed ? (
    <SettingResetButton ariaLabel={ariaLabel} onClick={() => resetGlassAppearance(keys)} />
  ) : null;
}

export function GlassSlider({
  id,
  label,
  value,
  min,
  max,
  display,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  display: string;
  onChange: (value: number) => void;
}) {
  const ratio = (value - min) / (max - min);
  const style = {
    "--settings-slider-progress": `${ratio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - ratio}rem`,
  } as CSSProperties;
  return (
    <div className="flex w-full items-center gap-3 sm:w-60">
      <input
        aria-label={label}
        className="settings-slider min-w-0 flex-1"
        id={id}
        max={max}
        min={min}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        step={1}
        style={style}
        type="range"
        value={value}
      />
      <output
        className="min-w-11 text-right text-xs font-medium tabular-nums text-foreground"
        htmlFor={id}
      >
        {display}
      </output>
    </div>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      variant="segmented"
      className="flex-wrap"
      value={[value]}
      onValueChange={(next) => {
        const selected = options.find((option) => option.value === next[0]);
        if (selected) onChange(selected.value);
      }}
    >
      {options.map((option) => (
        <Toggle key={option.value} value={option.value}>
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

export const BACKGROUND_EFFECT_OPTIONS = BACKGROUND_EFFECTS.map((effect) => ({
  value: effect,
  label: BACKGROUND_EFFECT_LABELS[effect],
}));

const HAZE_STYLE_OPTIONS = HAZE_STYLES.map((style) => ({
  value: style,
  label: HAZE_STYLE_LABELS[style],
}));

export const BACKGROUND_SCOPE_OPTIONS: readonly { value: ChatBackgroundScope; label: string }[] = [
  { value: "empty", label: msg("Empty only") },
  { value: "all", label: msg("All sessions") },
];

const percent = (value: number) => Math.round(value * 100);

export function ColorSettingsSection() {
  const gt = useGT();
  const { appearance: a } = useGlassState();
  const L = GLASS_LIMITS;
  return (
    <SettingsSection
      id="appearance-color"
      title={gt("Color")}
      description={gt(
        "Hue and saturation tint every surface. Lightness only moves the dark theme.",
      )}
    >
      <SettingsRow
        title={gt("Hue")}
        description={gt("Base hue for accents and tinted surfaces.")}
        resetAction={<ResetButton ariaLabel={gt("Reset hue to default")} keys={["hue"]} />}
        control={
          <GlassSlider
            id="theme-hue"
            label={gt("Hue")}
            value={a.hue}
            min={L.hue.min}
            max={L.hue.max}
            display={`${a.hue}°`}
            onChange={(hue) => updateGlassAppearance({ hue })}
          />
        }
      />
      <SettingsRow
        title={gt("Saturation")}
        description={gt("How strongly the hue tints the interface. Zero keeps it neutral.")}
        resetAction={
          <ResetButton ariaLabel={gt("Reset saturation to default")} keys={["saturation"]} />
        }
        control={
          <GlassSlider
            id="theme-saturation"
            label={gt("Saturation")}
            value={a.saturation}
            min={L.saturation.min}
            max={L.saturation.max}
            display={`${a.saturation}%`}
            onChange={(saturation) => updateGlassAppearance({ saturation })}
          />
        }
      />
      <SettingsRow
        title={gt("Dark-mode lightness")}
        description={gt(
          "Base brightness of the dark theme. Lower values are darker; zero is true black.",
        )}
        resetAction={
          <ResetButton
            ariaLabel={gt("Reset dark-mode lightness to default")}
            keys={["darkLightness"]}
          />
        }
        control={
          <GlassSlider
            id="theme-dark-lightness"
            label={gt("Dark-mode lightness")}
            value={a.darkLightness}
            min={L.darkLightness.min}
            max={L.darkLightness.max}
            display={`${a.darkLightness}%`}
            onChange={(darkLightness) => updateGlassAppearance({ darkLightness })}
          />
        }
      />
    </SettingsSection>
  );
}

/** Translucency only exists where the desktop shell can blur behind the window. */
export function TranslucencySettingsSection() {
  const gt = useGT();
  const { appearance: a } = useGlassState();
  if (!isElectron || !isMacPlatform(navigator.platform)) return null;
  const L = GLASS_LIMITS;
  return (
    <SettingsSection
      id="appearance-translucency"
      title={gt("Translucency")}
      description={gt(
        "How much of the desktop shows through the window. Blur costs more to composite the higher it goes.",
      )}
    >
      <SettingsRow
        title={gt("Sidebar opacity")}
        description={gt("Applies to the sidebar and the other glass panes.")}
        resetAction={
          <ResetButton
            ariaLabel={gt("Reset sidebar opacity to default")}
            keys={["sidebarOpacity"]}
          />
        }
        control={
          <GlassSlider
            id="sidebar-opacity"
            label={gt("Sidebar opacity")}
            value={percent(a.sidebarOpacity)}
            min={percent(L.sidebarOpacity.min)}
            max={percent(L.sidebarOpacity.max)}
            display={`${percent(a.sidebarOpacity)}%`}
            onChange={(value) => updateGlassAppearance({ sidebarOpacity: value / 100 })}
          />
        }
      />
      <SettingsRow
        title={gt("Blur radius")}
        description={gt("Background blur behind the window.")}
        resetAction={
          <ResetButton ariaLabel={gt("Reset blur radius to default")} keys={["blurRadius"]} />
        }
        control={
          <GlassSlider
            id="window-blur-radius"
            label={gt("Blur radius")}
            value={a.blurRadius}
            min={L.blurRadius.min}
            max={L.blurRadius.max}
            display={`${a.blurRadius}`}
            onChange={(blurRadius) => updateGlassAppearance({ blurRadius })}
          />
        }
      />
      <SettingsRow
        title={gt("Main pane glass")}
        description={gt(
          "Extend the translucent treatment to the main pane behind sessions and editors.",
        )}
        resetAction={
          <ResetButton
            ariaLabel={gt("Reset main pane glass to default")}
            keys={["mainPaneGlass"]}
          />
        }
        control={
          <Switch
            aria-label={gt("Main pane glass")}
            checked={a.mainPaneGlass}
            onCheckedChange={(mainPaneGlass) => updateGlassAppearance({ mainPaneGlass })}
          />
        }
      />
      <SettingsRow
        title={gt("New layout")}
        description={gt(
          "The sidebar and title bar sit on the glass, and the workspace floats in a rounded card beside them.",
        )}
        resetAction={
          <ResetButton ariaLabel={gt("Reset new layout to default")} keys={["insetLayout"]} />
        }
        control={
          <Switch
            aria-label={gt("New layout")}
            checked={a.insetLayout}
            onCheckedChange={(insetLayout) => updateGlassAppearance({ insetLayout })}
          />
        }
      />
    </SettingsSection>
  );
}

/** The image card shared by the global and project background settings. */
export function BackgroundImagePicker({
  imageUrl,
  haze,
  emptyOpacity,
  busy,
  error,
  onChoose,
  onRemove,
  emptyLabel,
  note,
  followFocalPoint = false,
  removable,
  video = false,
}: {
  imageUrl: string | null;
  /** imageUrl is a video, which plays in an element instead of a CSS background. */
  video?: boolean;
  haze: boolean;
  emptyOpacity: number;
  busy: boolean;
  error: string | null;
  onChoose: (file: File) => void;
  onRemove: () => void;
  emptyLabel?: string;
  note?: ReactNode;
  /** Frame the preview on the global image's focal point; otherwise it stays centered. */
  followFocalPoint?: boolean;
  /** Offer Remove even without an image, for a background that can go away entirely. */
  removable?: boolean;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const choose = () => fileInputRef.current?.click();
  const focalRef = useFocalBackgroundRef(followFocalPoint);
  return (
    <div className="px-3 py-3 sm:px-4">
      <input
        ref={fileInputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onChoose(file);
        }}
      />
      <div className="overflow-hidden rounded-lg border border-border">
        {imageUrl ? (
          <div
            ref={focalRef}
            className="relative h-36"
            style={
              followFocalPoint
                ? undefined
                : ({ "--chat-background-position": "center" } as CSSProperties)
            }
          >
            {haze ? (
              <GradientBlurBackground
                className="gradient-blur-preview absolute inset-0"
                videoSrc={video ? imageUrl : null}
                style={
                  {
                    "--chat-background-image": video ? "none" : `url(${JSON.stringify(imageUrl)})`,
                    opacity: emptyOpacity,
                  } as CSSProperties
                }
              />
            ) : video ? (
              <BackgroundVideo src={imageUrl} style={{ opacity: emptyOpacity }} />
            ) : (
              <div
                aria-hidden
                className="size-full bg-cover bg-no-repeat"
                style={{
                  backgroundImage: `url(${JSON.stringify(imageUrl)})`,
                  backgroundPosition: "var(--chat-background-position, center)",
                  opacity: emptyOpacity,
                }}
              />
            )}
            <span className="pointer-events-none absolute bottom-2 left-2 text-2xs text-muted-foreground">
              <T>
                Empty chat preview at <Var>{percent(emptyOpacity)}</Var>%
              </T>
            </span>
          </div>
        ) : (
          <button
            type="button"
            onClick={choose}
            disabled={busy}
            className="flex h-36 w-full flex-col items-center justify-center gap-2 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
          >
            {busy ? (
              <Spinner className="size-5" />
            ) : (
              <ImagePlusIcon className="size-5" aria-hidden />
            )}
            <span className="text-xs">{emptyLabel ?? <T>Choose an image or video</T>}</span>
          </button>
        )}
      </div>
      {imageUrl || removable ? (
        <div className="mt-3 flex items-center justify-end gap-2">
          {imageUrl ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={choose}>
              {busy ? <Spinner className="size-3.5" /> : null}
              <T context="verb, replaces the background">Change</T>
            </Button>
          ) : null}
          <Button size="sm" variant="destructive-outline" disabled={busy} onClick={onRemove}>
            <T>Remove</T>
          </Button>
        </div>
      ) : null}
      {note ? <p className="mt-2 text-xs text-muted-foreground">{note}</p> : null}
      {error ? <p className="mt-2 text-xs text-destructive-foreground">{error}</p> : null}
    </div>
  );
}

const FOCUS_KEY_STEP = 5;

/**
 * The whole image with a marker on the focal point. Click, drag, or use the
 * arrow keys to move it.
 */
function FocusPointSurface({
  imageUrl,
  video,
  focus,
  onChange,
}: {
  imageUrl: string;
  video: boolean;
  focus: BackgroundFocus;
  onChange: (focus: BackgroundFocus) => void;
}) {
  const gt = useGT();
  const clamp = (value: number) => Math.round(Math.min(100, Math.max(0, value)));
  const moveTo = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onChange({
      x: clamp(((event.clientX - box.left) / box.width) * 100),
      y: clamp(((event.clientY - box.top) / box.height) * 100),
    });
  };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={gt("Focal point")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={focus.x}
      aria-valuetext={gt("{x}% from the left, {y}% from the top", { x: focus.x, y: focus.y })}
      className="relative cursor-crosshair touch-none overflow-hidden rounded-md border border-border outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        moveTo(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) moveTo(event);
      }}
      onKeyDown={(event) => {
        const delta = {
          ArrowLeft: [-FOCUS_KEY_STEP, 0],
          ArrowRight: [FOCUS_KEY_STEP, 0],
          ArrowUp: [0, -FOCUS_KEY_STEP],
          ArrowDown: [0, FOCUS_KEY_STEP],
        }[event.key];
        if (!delta) return;
        event.preventDefault();
        onChange({ x: clamp(focus.x + delta[0]!), y: clamp(focus.y + delta[1]!) });
      }}
    >
      {video ? (
        <video
          aria-hidden
          src={imageUrl}
          autoPlay
          muted
          loop
          playsInline
          disablePictureInPicture
          className="block max-h-[65vh] max-w-full"
        />
      ) : (
        <img alt="" draggable={false} src={imageUrl} className="block max-h-[65vh] max-w-full" />
      )}
      <span
        aria-hidden
        className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm ring-1 ring-black/40"
        style={{ left: `${focus.x}%`, top: `${focus.y}%` }}
      />
    </div>
  );
}

/** A thumbnail of the focal point that opens a large view to place it. */
function FocusPointPicker({
  imageUrl,
  video,
  imageAspect,
  slot,
  focus,
  onChange,
}: {
  imageUrl: string;
  video: boolean;
  imageAspect: number | null;
  slot: number;
  focus: BackgroundFocus;
  onChange: (focus: BackgroundFocus) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={gt("Set the focal point, now {x}% from the left and {y}% from the top", {
          x: focus.x,
          y: focus.y,
        })}
        className="relative h-20 shrink-0 cursor-zoom-in overflow-hidden rounded-md border border-border bg-no-repeat outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        style={{
          aspectRatio: imageAspect ?? 16 / 9,
          backgroundImage: video ? undefined : `url(${JSON.stringify(imageUrl)})`,
          backgroundSize: "100% 100%",
        }}
        onClick={() => setOpen(true)}
      >
        {video ? <BackgroundVideo src={imageUrl} className="object-fill" /> : null}
        <span
          aria-hidden
          className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm ring-1 ring-black/40"
          style={{ left: `${focus.x}%`, top: `${focus.y}%` }}
        />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="max-w-[min(64rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>
              <T>
                Focal point for background <Var>{slot}</Var>
              </T>
            </DialogTitle>
            <DialogDescription>
              <T>Click or drag to the part of the image to keep in view. Arrow keys nudge it.</T>
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-center px-6">
            <FocusPointSurface
              imageUrl={imageUrl}
              video={video}
              focus={focus}
              onChange={onChange}
            />
          </div>
          <DialogFooter variant="bare">
            <Button
              variant="outline"
              disabled={
                focus.x === DEFAULT_BACKGROUND_FOCUS.x && focus.y === DEFAULT_BACKGROUND_FOCUS.y
              }
              onClick={() => onChange(DEFAULT_BACKGROUND_FOCUS)}
            >
              <T context="verb, centers the focal point">Center</T>
            </Button>
            <Button onClick={() => setOpen(false)}>
              <T>Done</T>
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}

/** Runs an image task with the busy and error state the pickers show. */
export function useImageTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    // No finally: the React Compiler skips components that use one.
    try {
      await task();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : m(msg("Could not update the background.")));
    }
    setBusy(false);
  };
  return { busy, error, run };
}

export function ChatBackgroundSettingsSection() {
  const gt = useGT();
  const messages = useMessages();
  const glass = useGlassState();
  const {
    appearance: a,
    imageUrl,
    imageKind,
    imageRevision,
    imageAspect,
    backgroundSlot,
    backgroundCount,
  } = glass;
  const addInputRef = useRef<HTMLInputElement>(null);
  const focus = showingBackgroundFocus(glass);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const flipShortcut = shortcutLabelForCommand(keybindings, "background.flip");
  const previewUrl = useBackgroundEffectUrl(
    imageKind === "video" ? null : imageUrl,
    imageKind === "image" ? a.backgroundEffect : "none",
    globalBackgroundSourceKey(imageRevision),
  );
  const { busy, error, run } = useImageTask();

  return (
    <SettingsSection
      id="chat-background"
      title={gt("Chat background")}
      description={gt("An image, GIF, or video behind your chat panes. It stays on this device.")}
    >
      <SettingsRow
        title={gt("Background")}
        description={
          flipShortcut
            ? gt(
                "ASCII is an animated scene; each numbered background has its own image, and + adds one. {shortcut} steps through them all; Off or an empty one shows none.",
                { shortcut: flipShortcut },
              )
            : gt(
                "ASCII is an animated scene; each numbered background has its own image, and + adds one. Background: Flip in Keyboard Shortcuts steps through them all; Off or an empty one shows none.",
              )
        }
        control={
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Segmented
              label={gt("Background")}
              value={String(backgroundSlot)}
              options={[
                { value: String(NO_BACKGROUND_SLOT), label: gt("Off") },
                { value: String(ASCII_BACKGROUND_SLOT), label: "ASCII" },
                ...Array.from({ length: backgroundCount }, (_, index) => ({
                  value: String(index + 1),
                  label: String(index + 1),
                })),
              ]}
              onChange={(value) => {
                const slot = Number(value);
                if (isBackgroundSlot(slot)) void setChatBackgroundSlot(slot);
              }}
            />
            <Button
              size="icon-sm"
              variant="outline"
              aria-label={gt("Add a background")}
              disabled={busy}
              onClick={() => addInputRef.current?.click()}
            >
              <PlusIcon />
            </Button>
            <input
              ref={addInputRef}
              type="file"
              accept={IMAGE_ACCEPT}
              className="hidden"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void run(() => addChatBackground(file));
              }}
            />
          </div>
        }
      />
      {backgroundSlot === NO_BACKGROUND_SLOT ? null : backgroundSlot === ASCII_BACKGROUND_SLOT ? (
        <SettingsRow
          title={gt("ASCII scene")}
          description={
            a.asciiScene === "ocean"
              ? gt(
                  "Sharks hunt schools of fish across the glass. Move the pointer to scare the fish; click to splash. It follows light and dark.",
                )
              : gt("An animated halftone scene from ascii.rest, drawn in its own colors.")
          }
          resetAction={
            <ResetButton ariaLabel={gt("Reset ASCII scene to default")} keys={["asciiScene"]} />
          }
          control={
            <Select
              value={a.asciiScene}
              onValueChange={(asciiScene) => {
                if (isAsciiScene(asciiScene)) updateGlassAppearance({ asciiScene });
              }}
            >
              <SelectTrigger size="sm" className="w-44" aria-label={gt("ASCII scene")}>
                <SelectValue>
                  {a.asciiScene === "ocean" ? gt("Ocean") : asciiSceneLabel(a.asciiScene)}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="ocean">
                  {gt("Ocean")}
                </SelectItem>
                {ASCII_SCENES.map((scene) => (
                  <SelectItem hideIndicator key={scene} value={scene}>
                    {asciiSceneLabel(scene)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      ) : (
        <BackgroundImagePicker
          imageUrl={previewUrl ?? imageUrl}
          video={imageKind === "video"}
          haze={a.haze}
          emptyOpacity={a.backgroundEmptyOpacity}
          busy={busy}
          error={error}
          onChoose={(file) => void run(() => setChatBackgroundImage(file))}
          onRemove={() => void run(removeChatBackgroundImage)}
          followFocalPoint
          removable={backgroundCount > 1}
        />
      )}
      {imageUrl ? (
        <>
          <SettingsRow
            title={gt("Background effect")}
            description={
              imageKind === "image"
                ? BACKGROUND_EFFECT_DESCRIPTIONS[a.backgroundEffect]
                : gt("GIFs and videos play as they are; effects apply to still images.")
            }
            resetAction={
              <ResetButton
                ariaLabel={gt("Reset background effect to default")}
                keys={["backgroundEffect"]}
              />
            }
            control={
              <Segmented
                label={gt("Background effect")}
                value={a.backgroundEffect}
                options={BACKGROUND_EFFECT_OPTIONS}
                onChange={(effect) => {
                  if (isBackgroundEffect(effect))
                    updateGlassAppearance({ backgroundEffect: effect });
                }}
              />
            }
          />
          <SettingsRow
            title={gt("Focal point")}
            description={gt(
              "The part of this background to keep in view; each background has its own. Click the image to place it.",
            )}
            resetAction={
              focus.x !== DEFAULT_BACKGROUND_FOCUS.x || focus.y !== DEFAULT_BACKGROUND_FOCUS.y ? (
                <SettingResetButton
                  ariaLabel={gt("Reset focal point to default")}
                  onClick={() => updateBackgroundFocus(DEFAULT_BACKGROUND_FOCUS)}
                />
              ) : null
            }
            control={
              <FocusPointPicker
                imageUrl={imageUrl}
                video={imageKind === "video"}
                imageAspect={imageAspect}
                slot={backgroundSlot}
                focus={focus}
                onChange={updateBackgroundFocus}
              />
            }
          />
          <SettingsRow
            title={gt("Haze")}
            description={gt("Takes the artwork away toward the bottom, over any effect.")}
            resetAction={<ResetButton ariaLabel={gt("Reset haze to default")} keys={["haze"]} />}
            control={
              <Switch
                aria-label={gt("Haze")}
                checked={a.haze}
                onCheckedChange={(haze) => updateGlassAppearance({ haze })}
              />
            }
          />
          {a.haze ? (
            <SettingsRow
              title={gt("Haze style")}
              description={HAZE_STYLE_DESCRIPTIONS[a.hazeStyle]}
              resetAction={
                <ResetButton ariaLabel={gt("Reset haze style to default")} keys={["hazeStyle"]} />
              }
              control={
                <Segmented
                  label={gt("Haze style")}
                  value={a.hazeStyle}
                  options={HAZE_STYLE_OPTIONS}
                  onChange={(hazeStyle) => {
                    if (isHazeStyle(hazeStyle)) updateGlassAppearance({ hazeStyle });
                  }}
                />
              }
            />
          ) : null}
        </>
      ) : null}
      {imageUrl || backgroundSlot === ASCII_BACKGROUND_SLOT ? (
        <>
          <SettingsRow
            title={gt("Show on")}
            description={gt("Empty sessions only, or every conversation.")}
            resetAction={
              <ResetButton ariaLabel={gt("Reset show on to default")} keys={["backgroundScope"]} />
            }
            control={
              <Segmented
                label={gt("Show background on")}
                value={a.backgroundScope}
                options={BACKGROUND_SCOPE_OPTIONS.map((option) => ({
                  value: option.value,
                  label: messages(option.label),
                }))}
                onChange={(backgroundScope) => updateGlassAppearance({ backgroundScope })}
              />
            }
          />
          <SettingsRow
            title={gt("Empty chat visibility")}
            description={gt("Background strength before a chat has messages.")}
            resetAction={
              <ResetButton
                ariaLabel={gt("Reset empty chat visibility to default")}
                keys={["backgroundEmptyOpacity"]}
              />
            }
            control={
              <GlassSlider
                id="chat-background-empty-visibility"
                label={gt("Empty chat background visibility")}
                value={percent(a.backgroundEmptyOpacity)}
                min={percent(GLASS_LIMITS.backgroundOpacity.min)}
                max={percent(GLASS_LIMITS.backgroundOpacity.max)}
                display={`${percent(a.backgroundEmptyOpacity)}%`}
                onChange={(value) => updateGlassAppearance({ backgroundEmptyOpacity: value / 100 })}
              />
            }
          />
          <SettingsRow
            title={gt("Session visibility")}
            description={gt("Background strength once the conversation has messages.")}
            resetAction={
              <ResetButton
                ariaLabel={gt("Reset session visibility to default")}
                keys={["backgroundSessionOpacity"]}
              />
            }
            control={
              <GlassSlider
                id="chat-background-session-visibility"
                label={gt("Session background visibility")}
                value={percent(a.backgroundSessionOpacity)}
                min={percent(GLASS_LIMITS.backgroundOpacity.min)}
                max={percent(GLASS_LIMITS.backgroundOpacity.max)}
                display={`${percent(a.backgroundSessionOpacity)}%`}
                onChange={(value) =>
                  updateGlassAppearance({ backgroundSessionOpacity: value / 100 })
                }
              />
            }
          />
        </>
      ) : null}
    </SettingsSection>
  );
}
