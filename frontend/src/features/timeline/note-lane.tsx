import { useEffect, useMemo, useRef, useState } from "react";
import { pitchName } from "@/session/harmony";
import type { Note } from "@/session/song";
import { isBlack, timeLabel } from "@/session/format";
import styles from "./piano-timeline.module.css";

export type NoteLaneProps = {
  visible: Note[];
  bounds: [number, number];
  start: number;
  seconds: number;
  position: number;
  study: boolean;
  names: boolean;
  pedal: boolean;
  selected?: Note;
  selectNote: (note: Note) => void;
};

// Keep positions stable across pages. The little extra space above and below the
// performance keeps the outer notes and their labels clear of the clip edges.
function pitchRange([min, max]: [number, number]) {
  const low = Math.max(0, Math.min(min - 2, 55));
  const high = Math.min(127, Math.max(max + 2, 72));
  return Array.from({ length: high - low + 1 }, (_, i) => high - i);
}

// A label can extend beyond a short note. Try nearby positions, leaving dense
// notes unlabelled until focused. Every note retains a name for assistive tech.
function placeNames(notes: Note[], start: number, seconds: number, rows: number, size: { width: number; height: number }) {
  const placed: { x: number; pitch: number; width: number }[] = [];
  const offsets = new Map<string, number>();
  for (const note of notes) {
    if (note.end <= start) continue;
    const x = Math.max(0, (note.start - start) / seconds * size.width);
    const width = pitchName(note.pitch).length > 2 ? 30 : 23;
    const near = placed.filter(p => Math.abs(note.pitch - p.pitch) * size.height / rows < 16);
    for (const shift of [0, -width + 2, 6, -width / 2, 12]) {
      const left = Math.max(0, Math.min(size.width - width, x + shift));
      if (near.some(p => p.x < left + width && p.x + p.width > left)) continue;
      placed.push({ x: left, pitch: note.pitch, width });
      offsets.set(note.id, left - x);
      break;
    }
  }
  return offsets;
}

export function NoteLane({ visible, bounds, start, seconds, position, study, names, selected, selectNote, pedal }: NoteLaneProps) {
  const lane = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(lane.current!);
    return () => observer.disconnect();
  }, []);

  const pitches = useMemo(() => pitchRange(bounds), [bounds]);
  const notes = useMemo(() => visible.filter(n => n.end > start), [visible, start]);
  const labels = useMemo(() => names ? placeNames(notes, start, seconds, pitches.length, size) : undefined,
    [notes, names, start, seconds, pitches, size]);
  const x = (time: number) => (time - start) / seconds * 100 + "%";
  const y = (pitch: number) => (pitches[0] - pitch + .5) / pitches.length * 100 + "%";
  const down = new Set(notes.filter(n => n.start <= position && position < n.end).map(n => n.pitch));
  const tabStop = notes.find(note => note.id === selected?.id) ?? notes[0];

  return (
    <>
      <div className={styles.grid} aria-hidden="true">
        {study && pitches.map(pitch => (
          <div key={pitch} className={styles.pitch} data-black={isBlack(pitch)} data-down={down.has(pitch)}
            style={{ top: y(pitch), height: 100 / pitches.length + "%" }}/>
        ))}
        {pitches.filter(p => p % 12 === 0).map(pitch => (
          <div key={pitch} className={styles.octave} style={{ top: y(pitch) }}><span>{pitchName(pitch)}</span></div>
        ))}
      </div>
      <div className={styles.roll} ref={lane} role="group" aria-label="Piano notes">
        {pedal && visible.map(n => n.soundEnd > n.end && (
          <i key={n.id} style={{ top: y(n.pitch), left: x(n.end), width: (n.soundEnd - n.end) / seconds * 100 + "%" }}/>
        ))}
        {notes.map((note, index) => {
          const name = pitchName(note.pitch);
          const from = Math.max(start, note.start);
          const active = note.start <= position && position < note.end;
          const label = name + " at " + timeLabel(note.start, true);
          return (
            <button key={note.id} className={styles.note} type="button" data-active={active}
              aria-pressed={selected?.id === note.id} aria-label={label} title={label} tabIndex={tabStop === note ? 0 : -1}
              style={{ top: y(note.pitch), left: x(from), width: (note.end - from) / seconds * 100 + "%" }}
              onClick={() => selectNote(note)}
              onKeyDown={event => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                const target = index + (event.key === "ArrowLeft" ? -1 : 1);
                lane.current?.querySelectorAll("button")[target]?.focus();
              }}>
              {names && <span data-crowded={!labels?.has(note.id)} style={{ left: labels?.get(note.id) ?? 0 }}>{name}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}
