"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "../../src/features/study/study-icons";
import styles from "./landing.module.css";

export default function PianoPreview() {
  const video = useRef<HTMLVideoElement>(null);
  const laptop = useRef<HTMLCanvasElement>(null);
  const tablet = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const clip = video.current!;
    const roll = laptop.current!.getContext("2d");
    const stage = tablet.current!.getContext("2d");
    if (!roll || !stage) return;

    // One packed video frame supplies both screens, even when playback skips frames.
    const draw = () => {
      if (clip.readyState < 2) return;
      roll.drawImage(clip, 0, 0, 960, 600, 0, 0, 960, 600);
      stage.drawImage(clip, 960, 0, 768, 576, 0, 0, 768, 576);
    };
    let frame = 0;
    const tick = () => {
      draw();
      if (!clip.paused) frame = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      tick();
    };
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const reduce = () => { if (motion.matches) clip.pause(); };
    motion.addEventListener("change", reduce);
    clip.addEventListener("playing", start);
    let disposed = false;
    if (!motion.matches) {
      void clip.play().catch((error: DOMException) => {
        // Keep the preview moving when the browser requires a gesture for sound.
        if (disposed || motion.matches || error.name !== "NotAllowedError") return;
        clip.muted = true;
        void clip.play().catch(() => {}); // The play button remains available.
      });
    }
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      clip.removeEventListener("playing", start);
      motion.removeEventListener("change", reduce);
      clip.pause();
    };
  }, []);

  function toggle(sound: boolean) {
    const clip = video.current!;
    if (sound) {
      clip.muted = !clip.muted;
      if (clip.muted) return;
    }
    if (clip.paused) void clip.play().catch(() => setPlaying(false));
    else if (!sound) clip.pause();
  }

  return (
    <>
      <figure className={styles.preview} aria-label="Chopin’s Ballade No. 1 played by Frank Lévy, in Roll and Stage views">
        <video ref={video} src="/study/ballade-68-99.mp4" hidden loop playsInline preload="none"
          onVolumeChange={event => setMuted(event.currentTarget.muted)}
          onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onError={() => setFailed(true)} />
        <div className={styles.laptop}>
          <canvas ref={laptop} width={960} height={600} />
        </div>
        <div className={styles.tablet}>
          <canvas ref={tablet} width={768} height={576} />
        </div>
      </figure>
      {!failed && (
        <div className={styles.controls} role="group" aria-label="Chopin, Ballade No. 1 preview">
          <button type="button" onClick={() => toggle(true)} aria-label={muted ? "Hear Chopin’s Ballade No. 1" : "Mute preview"}>
            <Icon name={muted ? "mute" : "volume"} />
          </button>
          <button type="button" onClick={() => toggle(false)} aria-label={playing ? "Pause preview" : "Play preview"}>
            <Icon name={playing ? "pause" : "play"} />
          </button>
        </div>
      )}
    </>
  );
}
