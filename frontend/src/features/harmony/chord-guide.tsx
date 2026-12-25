import type { ReactNode } from "react";
import { chordAt, type Chord } from "@/session/harmony";
import { Icon } from "@/design-system/icons";
import { timeLabel } from "@/session/format";
import { ChordStaff } from "../notation/staff";
import styles from "./chord-guide.module.css";

type GuideProps = {
  label?: string;
  chords: Chord[];
  position: number;
  seek: (time: number) => void;
  showChords: boolean;
  showStaff: boolean;
  divider?: ReactNode;
};

export function ChordGuide({ label = "Practice guide", chords, position, seek, showChords, showStaff, divider }: GuideProps) {
  if (!showChords && !showStaff) return null;
  const { chord, next, status } = chordAt(chords, position);
  return (
    <section className={styles.guide} data-split={showStaff && showChords} aria-label={label}>
      {showChords && (
        <div className={styles.harmony}>
          {showStaff && divider}
          <div className={styles.readout}>
            <div className={styles.chord}>
              <span>{chord ? status : "No estimate"}</span>
              <strong data-long={(chord?.symbol.length ?? 0) >= 5}>{chord?.symbol ?? "—"}</strong>
              <span>{chord?.quality}</span>
            </div>
            <div className={styles.detail}>
              <div><span>Tones</span><b>{chord?.tones.join("  ") ?? "—"}</b></div>
              <div><span>Degrees</span><b>{chord?.intervals.join("  ") ?? "—"}</b></div>
              <button type="button" disabled={!next} onClick={() => next && seek(next.start)}
                title={next ? "Seek to " + next.symbol + " at " + timeLabel(next.start, true) : undefined}>
                <span>Next <Icon name="right" size={13}/></span><strong>{next?.symbol ?? "—"}</strong>
              </button>
            </div>
          </div>
        </div>
      )}
      {showStaff && <ChordStaff chord={chord}/>}
    </section>
  );
}
