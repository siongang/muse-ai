import { Icon } from "../study/study-icons";
import { timeLabel } from "../study/study-format";
import type { Note } from "../study/song";
import type { Chord } from "../study/harmony";
import { pitchName } from "../study/harmony";
import { ChordStaff, chordAt } from "./guide";
import { Divider, type Resize } from "./divider";
import styles from "./inspector.module.css";

export function Inspector({ notes, selected, chords, position, seek, selectNote, resize, close, lastIndex }: {
  lastIndex: number; notes: Note[]; selected?: Note; chords?: Chord[]; position: number;
  selectNote: (note: Note) => void; seek: (time: number) => void; resize: Resize; close: () => void;
}) {
  const { chord, next, status } = chordAt(chords ?? [], position);
  const index = selected ? notes.indexOf(selected) : lastIndex;
  const note = notes[index];
  return (
    <aside className={styles.inspector} aria-label="Inspector">
      <Divider panel="inspector" edge="left" resize={resize}/>
      <header>Inspector<button onClick={close} aria-label="Hide inspector"><Icon name="close" size={16}/></button></header>
      <div className={styles.content}>
        {chords && <section>
          <small>{chord ? status : "No estimate"}</small>
          {chord && <>
            <h2>{chord.symbol}</h2>
            <p>{chord.quality}</p>
            <div className={styles.diagram}><ChordStaff chord={chord}/></div>
            <dl>
              <dt>Tones</dt><dd>{chord.tones.join("  ")}</dd>
              <dt>Degrees</dt><dd>{chord.intervals.join("  ")}</dd>
            </dl>
            {next && <button className={styles.next} onClick={() => seek(next.start)}>
              Next chord <b>{next.symbol}</b><Icon name="right" size={15}/>
            </button>}
          </>}
        </section>}
        <section>
          <div className={styles.step}>
            <small>{selected ? "Selected note" : "Last onset"}</small>
            <button aria-label="Previous note" disabled={index <= 0} onClick={() => selectNote(notes[index - 1])}><Icon name="left"/></button>
            <button aria-label="Next note" disabled={index >= notes.length - 1} onClick={() => selectNote(notes[index + 1])}><Icon name="right"/></button>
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
