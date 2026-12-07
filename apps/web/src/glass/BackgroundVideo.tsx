import { type CSSProperties, useEffect, useRef } from "react";

/** How often a video rechecks whether it shows, since CSS alone decides that. */
const VISIBILITY_POLL_MS = 1000;

/**
 * A video background, drawn where an image background would be the CSS
 * background-image. Muted and looping; with reduced motion it holds its first frame.
 * It only plays while it shows: hidden, transparent (as the Haze copies are
 * while Haze is off), or in a hidden window, it pauses so it stops decoding.
 */
export function BackgroundVideo({
  src,
  className = "",
  style,
}: {
  src: string;
  className?: string;
  style?: CSSProperties;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- plays or pauses the video element as its visibility and the window's change
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      const showing =
        !document.hidden &&
        !reducedMotion.matches &&
        video.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      if (!showing) video.pause();
      else if (video.paused) video.play().catch(() => {});
    };
    sync();
    const timer = setInterval(sync, VISIBILITY_POLL_MS);
    document.addEventListener("visibilitychange", sync);
    reducedMotion.addEventListener("change", sync);
    // A new source starts paused.
    video.addEventListener("loadstart", sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
      reducedMotion.removeEventListener("change", sync);
      video.removeEventListener("loadstart", sync);
    };
  }, []);

  return (
    <video
      ref={videoRef}
      aria-hidden
      src={src}
      muted
      loop
      playsInline
      disablePictureInPicture
      className={`background-video ${className}`}
      style={style}
    />
  );
}
