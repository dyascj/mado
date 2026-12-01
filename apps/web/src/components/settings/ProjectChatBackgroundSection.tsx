import { useGT, useMessages } from "gt-react";

import {
  BACKGROUND_EFFECT_DESCRIPTIONS,
  GLASS_LIMITS,
  isBackgroundEffect,
} from "../../glass/glassAppearance";
import {
  backgroundEffectFor,
  defaultProjectChatBackgroundSettings,
  removeProjectChatBackground,
  setProjectChatBackgroundImage,
  updateProjectChatBackgroundSettings,
  projectBackgroundSourceKey,
  useBackgroundEffectUrl,
  useProjectChatBackground,
} from "../../glass/projectChatBackground";
import {
  BACKGROUND_EFFECT_OPTIONS,
  BACKGROUND_SCOPE_OPTIONS,
  BackgroundImagePicker,
  GlassSlider,
  Segmented,
  useImageTask,
} from "./GlassSettings";
import { Switch } from "../ui/switch";
import { SettingsRow, SettingsSection } from "./settingsLayout";

const percent = (value: number) => Math.round(value * 100);

/**
 * A project's own chat background. With an image it overrides the global
 * background on this project's chats; without one the project follows Appearance.
 */
export function ProjectChatBackgroundSection({
  projectKey,
  projectName,
}: {
  projectKey: string;
  projectName: string;
}) {
  const gt = useGT();
  const messages = useMessages();
  const background = useProjectChatBackground(projectKey);
  const settings = background?.settings ?? defaultProjectChatBackgroundSettings();
  const video = background?.kind === "video";
  const previewUrl = useBackgroundEffectUrl(
    background && !video ? background.src : null,
    backgroundEffectFor(background),
    projectBackgroundSourceKey(background?.revision ?? 0),
  );
  const { busy, error, run } = useImageTask();
  const L = GLASS_LIMITS.backgroundOpacity;

  return (
    <SettingsSection
      id="project-chat-background"
      title={gt("Background image")}
      description={gt("Choose a background image, GIF, or video for {projectName}.", {
        projectName,
      })}
    >
      <BackgroundImagePicker
        imageUrl={background ? (previewUrl ?? background.src) : null}
        video={video}
        haze={settings.haze}
        emptyOpacity={settings.emptyOpacity}
        busy={busy}
        error={error}
        emptyLabel={gt("Choose image or video")}
        note={
          background
            ? gt("This image overrides the global background for this project.")
            : gt("This project currently follows the global Appearance setting.")
        }
        onChoose={(file) =>
          void run(() => setProjectChatBackgroundImage(projectKey, file, settings))
        }
        onRemove={() => void run(() => removeProjectChatBackground(projectKey))}
      />
      {background ? (
        <>
          <SettingsRow
            title={gt("Background effect")}
            description={
              background.kind === "image"
                ? BACKGROUND_EFFECT_DESCRIPTIONS[settings.effect]
                : gt("GIFs and videos play as they are; effects apply to still images.")
            }
            control={
              <Segmented
                label={gt("Project background effect")}
                value={settings.effect}
                options={BACKGROUND_EFFECT_OPTIONS}
                onChange={(effect) => {
                  if (isBackgroundEffect(effect))
                    updateProjectChatBackgroundSettings(projectKey, { effect });
                }}
              />
            }
          />
          <SettingsRow
            title={gt("Haze")}
            description={gt(
              "Takes the artwork away toward the bottom, in the style set in Appearance.",
            )}
            control={
              <Switch
                aria-label={gt("Project background haze")}
                checked={settings.haze}
                onCheckedChange={(haze) =>
                  updateProjectChatBackgroundSettings(projectKey, { haze })
                }
              />
            }
          />
          <SettingsRow
            title={gt("Show on")}
            description={gt("Empty sessions only, or every conversation.")}
            control={
              <Segmented
                label={gt("Show project background on")}
                value={settings.scope}
                options={BACKGROUND_SCOPE_OPTIONS.map((option) => ({
                  value: option.value,
                  label: messages(option.label),
                }))}
                onChange={(scope) => updateProjectChatBackgroundSettings(projectKey, { scope })}
              />
            }
          />
          <SettingsRow
            title={gt("Empty chat visibility")}
            description={gt("Background strength before a chat has messages.")}
            control={
              <GlassSlider
                id="project-background-empty-visibility"
                label={gt("Project empty chat background visibility")}
                value={percent(settings.emptyOpacity)}
                min={percent(L.min)}
                max={percent(L.max)}
                display={`${percent(settings.emptyOpacity)}%`}
                onChange={(value) =>
                  updateProjectChatBackgroundSettings(projectKey, { emptyOpacity: value / 100 })
                }
              />
            }
          />
          <SettingsRow
            title={gt("Session visibility")}
            description={gt("Background strength once the conversation has messages.")}
            control={
              <GlassSlider
                id="project-background-session-visibility"
                label={gt("Project session background visibility")}
                value={percent(settings.sessionOpacity)}
                min={percent(L.min)}
                max={percent(L.max)}
                display={`${percent(settings.sessionOpacity)}%`}
                onChange={(value) =>
                  updateProjectChatBackgroundSettings(projectKey, { sessionOpacity: value / 100 })
                }
              />
            }
          />
        </>
      ) : null}
    </SettingsSection>
  );
}
