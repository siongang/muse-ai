import type { Chord } from "@/session/harmony";
import styles from "./chord-tones.module.css";

export function ChordTones({ chord }: { chord: Chord }) {
  return (
    <div className={styles.tones} role="group" aria-label="Chord tones and degrees">
      {chord.tones.map((tone, i) => <span key={tone}><b>{tone}</b>{chord.intervals[i]}</span>)}
    </div>
  );
}
