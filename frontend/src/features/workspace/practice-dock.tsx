import type { ReactNode } from "react";
import { Divider, type Resize } from "./divider";
import styles from "./workspace.module.css";

// The dock owns placement. Its children have no knowledge of neighbouring tools.
export function PracticeDock({ harmony, keyboard, video, passage, resize }: {
  harmony: ReactNode;
  keyboard: ReactNode;
  video: ReactNode;
  passage: boolean;
  resize: Resize;
}) {
  const guide = Boolean(harmony || keyboard);
  if (!guide && !video) return null;
  return (
    <div className={styles.dock} data-split={Boolean(guide && video)}
      data-harmony={Boolean(harmony)} data-keys={Boolean(keyboard)} data-passage={passage}>
      {guide && (
        <div className={styles.guide}>
          {harmony && <div className={styles.harmony}>{harmony}</div>}
          {keyboard}
        </div>
      )}
      {video && (
        <div className={styles.video}>
          {video}
          {guide && <Divider panel="video" edge="left" resize={resize}/>}
        </div>
      )}
      <Divider panel="dock" edge="bottom" resize={resize}/>
    </div>
  );
}
