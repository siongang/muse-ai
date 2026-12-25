"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { pitchName, type Chord } from "../../study/harmony";
import { prepareNotes } from "../../study/note-index";
import type { Note, Song } from "../../study/song";
import { isBlack, timeLabel } from "../../study/study-format";
import { Icon } from "../../study/study-icons";
import styles from "./piano-timeline.module.css";

export type PianoTimelineProps = {
  song: Song;
  source?: "recording" | "midi";
  prepared?: ReturnType<typeof prepareNotes>;
  chords: Chord[];
  study: boolean;
  start: number;
  seconds: number;
  position: number;
  seek: (time: number) => void;
  selectNote: (note: Note) => void;
  selected?: Note;
  showChords: boolean;
  names: boolean;
  pedal: boolean;
  volume: number;
  setVolume: (value: number) => void;
  divider?: ReactNode;
};

type WindowProps = Pick<PianoTimelineProps, "start" | "seconds" | "position" | "seek">;

function TrackRail({ song, source, volume, setVolume, divider }: Pick<PianoTimelineProps,
  "song" | "source" | "volume" | "setVolume" | "divider">) {
  const audio = source ? source === "recording" : song.kind === "audio";
  const [previousVolume, remember] = useState(.8);
  const piano = !audio && song.notes.length > 0;
  const label = piano ? "Grand piano" : "Recording";
  return (
    <div className={styles.rail}>
      <div className={styles.instrument}>
        <Icon name={piano ? "keyboard" : "volume"} size={24}/>
        <strong>{label}</strong>
        <small>{audio ? "Audio" : "MIDI"}</small>
      </div>
      <div className={styles.level}>
        <button type="button" aria-label={piano ? "Mute piano" : "Mute recording"} aria-pressed={!volume}
          onClick={() => {
            if (volume) remember(volume);
            setVolume(volume ? 0 : previousVolume);
          }}>
          <Icon name="mute" size={15}/>
        </button>
        <input aria-label={piano ? "Piano level" : "Recording level"} type="range" min={0} max={1} step={.01}
          value={volume} aria-valuetext={Math.round(volume * 100) + "%"}
          onChange={event => setVolume(event.currentTarget.valueAsNumber)}/>
      </div>
      {divider}
    </div>
  );
}

function ChordRibbon({ chords, start, seconds, seek, position }: WindowProps & { chords: Chord[] }) {
  const end = start + seconds;
  const visible = useMemo(() => chords.filter(c => c.end > start && c.start < end), [chords, start, end]);
  return (
    <div className={styles.chords} role="group" aria-label="Chord timeline">
      {visible.map(chord => {
        const from = Math.max(start, chord.start);
        const label = chord.symbol + " at " + timeLabel(chord.start, true);
        return (
          <button type="button" key={chord.start} aria-label={label} title={label}
            aria-current={position >= chord.start && position < chord.end}
            style={{ left: (from - start) / seconds * 100 + "%", width: (Math.min(end, chord.end) - from) / seconds * 100 + "%" }}
            onClick={() => seek(chord.start)}>
            {chord.symbol}
          </button>
        );
      })}
    </div>
  );
}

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

function NoteLane({ song, prepared, start, seconds, position, study, names, selected, selectNote, pedal }: Omit<PianoTimelineProps,
  "chords" | "showChords" | "volume" | "setVolume" | "seek" | "divider">) {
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

  const index = useMemo(() => prepared ?? prepareNotes(song), [prepared, song]);
  const pitches = useMemo(() => pitchRange(index.bounds), [index]);
  const visible = useMemo(() => index.between(start, start + seconds), [index, start, seconds]);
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

export function PianoTimeline(props: PianoTimelineProps) {
  const { song, study, position, seek, start, seconds, chords, showChords } = props;
  const hasNotes = song.notes.length > 0;
  const showRibbon = showChords && chords.length > 0;
  const end = Math.min(song.duration, start + seconds);
  const time = Math.min(end, Math.max(position, start));
  return (
    <section className={styles.timeline} data-study={study} data-chords={showRibbon} aria-label="Timeline">
      {showRibbon && <>
        <div className={styles.heading}>{study ? <Icon name="music" size={15}/> : "Chords"}</div>
        <ChordRibbon {...props}/>
      </>}
      <div className={styles.heading}>{study ? null : "Tracks"}</div>
      <div className={styles.ruler} role="group" aria-label="Time ruler">
        {Array.from({ length: 8 }, (_, index) => {
          const at = start + seconds * index / 8;
          return <button type="button" key={index} disabled={at >= end} aria-label={"Seek to " + timeLabel(at, true)}
            onClick={() => seek(at)}>{Number(at.toFixed(3))}s</button>;
        })}
      </div>
      {study ? <div/> : <TrackRail {...props}/>}
      <div className={styles.lane}>
        {hasNotes ? <NoteLane {...props}/> : <div className={styles.empty}>Recording · No piano notes available</div>}
        <input className={styles.seek} type="range" aria-label="Seek in timeline" min={start} max={end}
          value={time} step={.001} aria-valuetext={timeLabel(time, true)}
          onChange={event => seek(event.currentTarget.valueAsNumber)}/>
        <div className={styles.playhead} aria-hidden="true" style={{ left: (time - start) / seconds * 100 + "%" }}/>
      </div>
    </section>
  );
}
