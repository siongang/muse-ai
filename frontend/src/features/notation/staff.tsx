import { useEffect, useMemo, useRef, useState } from "react";
import { pitchName, type Chord } from "@/session/harmony";
import type { Note } from "@/session/song";
import { timeLabel } from "@/session/format";
import styles from "./staff.module.css";

function PianoClefs() {
  return (
    <g fill="#f1f2f4">
      <path d="M14 15C1 24 18 52 4 62C18 72 1 100 14 109C-3 101 15 72 2 62C15 52-3 23 14 15Z"/>
      <path d="M34 45C22 39 32 26 41 33C52 42 36 58 25 46C12 31 46 18 37 4C29 10 35 26 39 53C42 68 25 64 28 57"
        fill="none" stroke="#f1f2f4" strokeWidth="1.65" strokeLinecap="round"/>
      <path d="M37 4C48 20 19 30 24 44C14 31 45 18 37 4M27 40C26 30 42 26 44 39C40 30 30 34 27 40"/>
      <circle cx="30" cy="57" r="3.4"/>
      <path d="M23 103C44 91 39 73 29 78Q24 80 25 84L23 84C24 71 46 73 42 87Q39 97 23 103"/>
      <circle cx="27" cy="84" r="3.5"/><circle cx="47" cy="80" r="1.55"/><circle cx="47" cy="88" r="1.55"/>
    </g>
  );
}

// A chord diagram, independent of the pianist's octave doublings. Keep the
// analyzer's spelling, including the bass of inverted or slash chords.
function chordHeads(chord: Chord) {
  const letter = (tone: string) => "CDEFGAB".indexOf(tone[0]);
  let previous = -1;
  let shifted = false;
  const columns: number[] = [];
  const upper = chord.tones.map(tone => {
    let step = letter(tone);
    while (step <= previous) step += 7;
    shifted = step === previous + 1 && previous >= 0 && !shifted;
    previous = step;
    const y = 56 - step * 4;
    let column = 0;
    if (tone.length > 1) {
      while (column < columns.length && columns[column] - y < 23) column++;
      columns[column] = y;
    }
    return { tone, y, shifted, column, bass: false };
  });
  return [...upper, { tone: chord.bass, y: 96 - letter(chord.bass) * 4, shifted: false, column: 0, bass: true }];
}

export function ChordStaff({ chord }: { chord?: Chord }) {
  const heads = chord ? chordHeads(chord) : [];
  return (
    <div className={styles.diagram}>
      <svg viewBox="0 -20 285 144" role="img"
        aria-label={chord ? `Chord diagram for ${chord.symbol}, bass ${chord.bass}, tones ${chord.tones.join(", ")}` : "No chord estimate"}>
        <g stroke="#959ba4" strokeWidth=".9">
          {[16, 76].map(top => (
            <path key={top} transform={`translate(16 ${top})`} d="M0 0h265M0 8h265M0 16h265M0 24h265M0 32h265"/>
          ))}
          <path d="M16 16v92M281 16v92"/>
        </g>
        <PianoClefs/>
        {heads.map(({ tone, y, shifted, column, bass }) => {
          const x = shifted ? 172 : 161;
          const lines = [56, 8, 0, -8].filter(line => line === 56 ? y === 56 : y <= line);
          return (
            <g key={bass ? "bass" : tone} fill={bass ? "var(--muse-active)" : "var(--muse-staff-tone)"}>
              {lines.map(line => <line key={line} x1={x-10} x2={x+10} y1={line} y2={line} stroke="#d2d6dc"/>)}
              {Array.from(tone.slice(1)).map((sign, index) => (
                <g key={index} transform={`translate(${161 - column * 17 - index * 7} ${y})`}>
                  {sign === "♯"
                    ? <path d="M-19 0v-2.5l10-3V-3ZM-19 6v-2.5l10-3V3ZM-17-8v18h1V-8ZM-12-10V8h1v-18Z"/>
                    : <path d="M-16-13h1.5V-1C-6-8-6 1-16 6Zm1.5 13v4Q-8-2-14.5 0" fillRule="evenodd"/>}
                </g>
              ))}
              <ellipse cx={x} cy={y} rx="5.9" ry="4.1"/>
              <ellipse transform={`translate(${x} ${y}) rotate(-32)`} rx="2.45" ry="3.3" fill="#26272a"/>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// Each staff step is half a space. The guide preserves played onsets, without
// imposing a meter or translating key releases into notated rhythmic values.
function pitchPlacement(pitch: number) {
  const label = pitchName(pitch);
  const step = Math.floor((pitch - 60) / 12) * 7 + "CDEFGAB".indexOf(label[0]);
  const treble = pitch >= 60;
  const y = (treble ? 56 : 68) - 4 * step;
  const top = treble ? 16 : 76;
  const ledger = [];
  for (let line = top - 8; line >= y; line -= 8) ledger.push(line);
  for (let line = top + 40; line <= y; line += 8) ledger.push(line);
  return { label, y, ledger };
}

type PassageProps = {
  notes: Note[];
  position: number;
  start: number;
  seconds: number;
  seek: (time: number) => void;
  selectNote: (note: Note) => void;
};

export function PassageStaff({ notes, position, start, seconds, seek, selectNote }: PassageProps) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 164 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  // The surrounding timeline provides --axis. CSS places the 38px clef gutter
  // immediately before that origin, keeping note onsets aligned at every zoom.
  const width = size.width * 210 / size.height;
  const left = 38 * width / size.width;
  const x = (at: number) => left + (at - start) / seconds * (width - left);
  const onsets = useMemo(() => notes.filter(n => n.end > start && n.start < start + seconds)
    .map(note => ({ note, ...pitchPlacement(note.pitch) })), [notes, start, seconds]);

  return (
    <div className={styles.staff} ref={box}>
      {seconds > 0 && width > left && (
        <svg viewBox={`0 -49 ${width} 210`} role="group" aria-label="Grand staff with MIDI pitches in performance time"
          onClick={event => {
            const rect = event.currentTarget.getBoundingClientRect();
            const point = (event.clientX - rect.left) * width / rect.width;
            if (point >= left) seek(start + seconds * (point - left) / (width - left));
          }}>
          <g stroke="#878b93" strokeWidth=".9">
            {[16, 76].map(top => (
              <g key={top}>
                {[0, 8, 16, 24, 32].map(d => <line key={d} x1={14} x2={width} y1={top + d} y2={top + d}/>)}
              </g>
            ))}
            <path d="M14 16v92"/>
          </g>
          <g transform={`scale(${Math.min(1, left / 55)} 1)`}><PianoClefs/></g>
          <line x1={x(position)} x2={x(position)} y1={-44} y2={156} stroke="var(--muse-active)" strokeWidth="1.6"/>
          {onsets.filter(({ note }) => note.start >= start || note.end > position).map(({ note, y, label, ledger }, index) => {
            const active = note.start <= position && note.end > position;
            const carried = note.start < start;
            const center = Math.max(left + 6, Math.min(width - 6, x(note.start)));
            const sustained = note.end <= position && note.soundEnd > position;
            const color = active ? "var(--muse-active)" : sustained ? "var(--muse-staff-held)" : "#f0f1f3";
            const description = "Staff note " + label + " at " + timeLabel(note.start, true);
            return (
              <g key={note.id} transform={`translate(${center} ${y})`} fill={color}
                role="button" aria-label={description} tabIndex={index === 0 ? 0 : -1}
                onClick={e => { e.stopPropagation(); selectNote(note); }}
                onKeyDown={event => {
                  const target = event.currentTarget;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    selectNote(note);
                  } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                    event.preventDefault();
                    const next = event.key === "ArrowLeft" ? target.previousElementSibling : target.nextElementSibling;
                    if (next instanceof SVGGElement) next.focus();
                  }
                }}>
                <title>{description}</title>
                {ledger.map(line => <line key={line} x1={-8} x2={8} y1={line - y} y2={line - y} stroke="#b6bdc5"/>)}
                {label.includes("♯") && <path d="M-16 0v-2.5l9-3V-3ZM-16 6v-2.5l9-3V3ZM-14-8v18h1V-8ZM-10-10V8h1v-18Z"/>}
                {label.includes("♭") && <path d="M-14-13h1.5V-1C-4-8-4 1-14 6Zm1.5 13v4Q-6-2-12.5 0" fillRule="evenodd"/>}
                {active && <circle r="9" fill="var(--muse-staff-glow)"/>}
                <ellipse rx="5.6" ry="3.9" transform="rotate(-20)" fill={carried ? "#26272a" : color}
                  stroke={carried ? color : "#26272a"} strokeWidth={carried ? 2 : .6}/>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
