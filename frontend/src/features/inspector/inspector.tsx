import { Icon } from "@/design-system/icons";
import { IconButton } from "@/design-system/primitives";
import { timeLabel } from "@/session/format";
import type { Note } from "@/session/song";
import { chordAt, pitchName, type Chord } from "@/session/harmony";
import type { StudyHarmony } from "@/session/study-context";
import { ChordTones } from "../harmony/chord-tones";
import { ChordStaff } from "../notation/staff";
import type { ReactNode } from "react";
import styles from "./inspector.module.css";

export function Inspector({ label = "Inspector", notes, selected, chords, harmony, position, seek, selectNote, divider, close, lastIndex }: {
  label?: string; lastIndex: number; notes: Note[]; selected?: Note; chords?: Chord[]; harmony?: StudyHarmony; position: number;
  selectNote: (note: Note) => void; seek: (time: number) => void; divider?: ReactNode; close: () => void;
}) {
  const { chord, next, status } = chordAt(chords ?? [], position);
  const degree = chord && harmony?.labels.get(chord);
  const index = selected ? notes.indexOf(selected) : lastIndex;
  const note = notes[index];
  return (
    <aside className={styles.inspector} aria-label={label}>
      {divider}
      <header>Inspector<IconButton icon="close" size={16} label="Hide inspector" onClick={close} /></header>
      <div className={styles.content}>
        {chords && <section>
          <small>{chord ? status : "No estimate"}</small>
          {chord && <>
            <h2>{chord.symbol}</h2>
            {degree && <p><b>{degree.numeral}</b> in {degree.key}</p>}
            <div className={styles.diagram}><ChordStaff chord={chord}/></div>
            <ChordTones chord={chord}/>
            <dl>
              <dt>Bass</dt><dd>{chord.bass}</dd>
            </dl>
            {next && <button type="button" className={styles.next} onClick={() => seek(next.start)}>
              Next chord <b>{next.symbol}</b><Icon name="right" size={15}/>
            </button>}
          </>}
        </section>}
        <section>
          <div className={styles.step}>
            <small>{selected ? "Selected note" : "Last onset"}</small>
            <IconButton icon="left" label="Previous note" disabled={index <= 0} onClick={() => selectNote(notes[index - 1])} />
            <IconButton icon="right" label="Next note" disabled={index >= notes.length - 1} onClick={() => selectNote(notes[index + 1])} />
          </div>
          {note ? <>
            <h2 className={styles.pitch}>{pitchName(note.pitch)}</h2>
            <dl>
              <dt>Onset</dt><dd>{timeLabel(note.start, true)}</dd>
              <dt>Key held</dt><dd>{Math.round((note.end - note.start) * 1000)} ms</dd>
              <dt>Pedal tail</dt><dd>{Math.round((note.soundEnd - note.end) * 1000)} ms</dd>
              <dt>Velocity</dt><dd>{note.velocity}</dd>
            </dl>
          </> : <p>Select a note to inspect it.</p>}
        </section>
      </div>
    </aside>
  );
}
