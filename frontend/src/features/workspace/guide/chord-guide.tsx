import type { ReactNode } from "react";
import { chordIndexAt, type Chord } from "../../study/harmony";
import { Icon } from "../../study/study-icons";
import { timeLabel } from "../../study/study-format";
import { ChordStaff } from "./staff";
import styles from "./guide.module.css";

export function chordAt(chords: readonly Chord[], position: number) {
  const active = chordIndexAt(chords, position);
  // Bridge brief gaps with a labeled reminder, without extending a detected interval.
  const upcoming = active < 0 ? chords.findIndex(chord => chord.start > position) : -1;
  const previous = (upcoming < 0 ? chords.length : upcoming) - 1;
  const recent = previous >= 0 && position - chords[previous].end <= 1;
  const index = active >= 0 ? active : recent ? previous : upcoming;
  const chord = index >= 0 ? chords[index] : undefined;
  let nextIndex = index + 1;
  while (nextIndex < chords.length && chords[nextIndex].symbol === chord?.symbol) nextIndex++;
  const next = chord && nextIndex < chords.length ? chords[nextIndex] : undefined;
  const status = active >= 0 ? "Estimated chord" : recent ? "Last estimate" : "Upcoming estimate";
  return { chord, next, status };
}

type GuideProps = {
  chords: Chord[];
  position: number;
  seek: (time: number) => void;
  showChords: boolean;
  showStaff: boolean;
  divider?: ReactNode;
};

export function ChordGuide({ chords, position, seek, showChords, showStaff, divider }: GuideProps) {
  if (!showChords && !showStaff) return null;
  const { chord, next, status } = chordAt(chords, position);
  return (
    <section className={styles.guide} data-split={showStaff && showChords} aria-label="Practice guide">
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
