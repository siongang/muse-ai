import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./performance-video.module.css";

export function PerformanceVideo({ file, position, playing }: {
  file: File; position: number; playing: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const video = ref.current!;
    video.src = url;
    return () => {
      video.pause();
      video.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [file]);

  // A shorter video pauses at its end. Resume it when the song loops or
  // the player seeks back into the duration of the video.
  useEffect(() => {
    const video = ref.current!;
    if (!Number.isFinite(video.duration)) return;
    const target = Math.min(position, video.duration);
    if (Math.abs(video.currentTime - target) > (playing ? .15 : .01)) video.currentTime = target;
  }, [position, playing]);

  const followPlayer = useCallback((video: HTMLVideoElement) => {
    if (!playing || video.currentTime >= video.duration) {
      if (!video.paused) video.pause();
    } else if (video.paused && !failed) {
      void video.play().catch(error => {
        if (error.name !== "AbortError") setFailed(true);
      });
    }
  }, [playing, failed]);

  useEffect(() => {
    followPlayer(ref.current!);
  }, [followPlayer]);

  return (
    <>
      <video className={styles.player} ref={ref} muted playsInline preload="auto" aria-label="Performance video"
        onLoadedMetadata={e => {
          e.currentTarget.currentTime = Math.min(position, e.currentTarget.duration);
          followPlayer(e.currentTarget);
        }}
        onSeeked={e => followPlayer(e.currentTarget)}
        onError={() => setFailed(true)}/>
      {failed && <span className={styles.videoError} role="alert">Couldn’t play this video.</span>}
    </>
  );
}
