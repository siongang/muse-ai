"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useStudySong } from "./use-study-song";
import { analyzeChords, chordIndexAt, pitchName, type Chord } from "./harmony";
import { ImportDialog } from "./import-dialog";
import { estimateKeys } from "./key-analysis";
import { PianoKeyboard, PianoRoll } from "./piano-views";
import type { Note, Song } from "./song";
import { timeLabel } from "./study-format";
import { Icon, MuseMark } from "./study-icons";
import { usePlayer } from "./use-player";
import styles from "./study.module.css";

function lowerBound(notes: Note[], time: number) {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (notes[middle].start < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

function prepareNotes(song: Song) {
  const notes = [...song.notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  let largestDuration = 0;
  let min = 127;
  let max = 0;
  for (const note of notes) {
    largestDuration = Math.max(largestDuration, note.soundEnd - note.start);
    min = Math.min(min, note.pitch);
    max = Math.max(max, note.pitch);
  }

  return {
    bounds: (notes.length ? [min, max] : [48, 72]) as [number, number],
    between(start: number, end: number) {
      return notes
        .slice(lowerBound(notes, start - largestDuration), lowerBound(notes, end))
        .filter((note) => note.soundEnd > start);
    },
  };
}

function TimelineRange({ label, value, max, onChange, volume = false }: {
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
  volume?: boolean;
}) {
  return (
    <div className={volume ? styles.volumeRange : styles.songRange} style={{ "--range-progress": `${(value / (max || 1)) * 100}%` } as CSSProperties}>
      <span className={styles.rangeTrack} aria-hidden="true"><span /></span>
      <input
        type="range"
        min={0}
        max={max}
        step="0.01"
        value={value}
        aria-label={label}
        aria-valuetext={volume ? `${Math.round(value * 100)} percent` : timeLabel(value, true)}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
    </div>
  );
}

function chordSpelling(pitch: number, chord: Chord | undefined) {
  if (chord) {
    const naturalPitch = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    for (const tone of [...chord.tones, chord.bass]) {
      const offset = naturalPitch[tone[0] as keyof typeof naturalPitch];
      if (offset === undefined) continue;
      const accidental = tone.slice(1).split("").reduce((sum, symbol) => sum + (symbol === "♯" ? 1 : -1), 0);
      const octave = (pitch - offset - accidental) / 12 - 1;
      if (Number.isInteger(octave)) return `${tone}${octave}`;
    }
  }
  return pitchName(pitch);
}

function Transport({ song, player, identity, actions }: {
  song: Song;
  player: ReturnType<typeof usePlayer>;
  identity: ReactNode;
  actions: ReactNode;
}) {
  const lastVolume = useRef(0.75);
  const canCompare = song.kind === "audio" && song.notes.length > 0;
  const playLabel = player.starting ? "Cancel playback" : player.playing ? "Pause" : "Play";
  return (
    <div className={styles.ribbon} data-compare={canCompare}>
      {identity}
      <div className={styles.playbackButtons} role="group" aria-label="Playback">
        <button className={styles.iconButton} type="button" title="Return to start" aria-label="Return to start" onClick={() => player.seek(0)}><Icon name="start" size={20} /></button>
        <button className={styles.playButton} type="button" aria-label={playLabel} title={`${playLabel} (Space)`} onClick={player.toggle}>
          {player.starting ? <span className={styles.spinner} /> : <Icon name={player.playing ? "pause" : "play"} size={22} />}
        </button>
      </div>
      <div className={styles.timelineControl}>
      <div className={styles.transportTime}>
        <span className={styles.elapsed}>{timeLabel(player.position, true)}</span>
        <span className={styles.timeSeparator} aria-hidden="true"> / </span>
        <span className={styles.totalTime}>{timeLabel(song.duration)}</span>
      </div>
      <TimelineRange label="Seek through song" value={player.position} max={song.duration} onChange={player.seek} />
      </div>
      <div className={styles.transportOptions}>
      {canCompare && (
        <div className={styles.sourceSwitch} role="group" aria-label="Playback source">
          <button type="button" aria-pressed={player.source === "recording"} onClick={() => player.setSource("recording")}>Original</button>
          <button type="button" aria-pressed={player.source === "midi"} onClick={() => player.setSource("midi")}>MIDI</button>
        </div>
      )}
      {song.notes.length > 0 && (
        <>
          <select
            className={styles.pianoSound}
            aria-label="MIDI piano sound"
            value={player.soundLoading ? "loading" : player.pianoSound}
            onChange={event => void player.setPianoSound(event.currentTarget.value === "acoustic" ? "acoustic" : "electric")}
          >
            <option value="electric">Electric piano</option>
            <option value="acoustic">Acoustic grand</option>
            {player.soundLoading && <option value="loading" disabled>Loading…</option>}
          </select>
          <span className="sr-only" role="status">{player.soundLoading ? "Loading piano sound…" : null}</span>
        </>
      )}
        <button className={styles.loopButton} type="button" title={player.phrase ? "Loop selected phrase" : "Loop whole song"} aria-label="Loop" aria-pressed={player.loop} onClick={player.toggleLoop}><Icon name="loop" /></button>
        <div className={styles.volumeControl}>
          <button className={styles.iconButton} type="button" title={player.volume ? "Mute" : "Unmute"} aria-label={player.volume ? "Mute" : "Unmute"} onClick={() => {
            if (player.volume > 0) {
              lastVolume.current = player.volume;
              player.setVolume(0);
            } else {
              player.setVolume(lastVolume.current);
            }
          }}><Icon name={player.volume ? "volume" : "mute"} /></button>
          <TimelineRange label="Volume" value={player.volume} max={1} onChange={player.setVolume} volume />
        </div>
      </div>
      {actions}
    </div>
  );
}

export type StudyVariant = "stage" | "roll";

function positionLabel(chord: Chord) {
  if (chord.bass === chord.root) return "Root position";
  const interval = chord.intervals[chord.tones.indexOf(chord.bass)];
  const degree = interval?.replace(/[♭♯]/g, "");
  if (degree === "3") return "1st inversion";
  if (degree === "5") return "2nd inversion";
  if (degree === "7") return "3rd inversion";
  return `${chord.bass} bass`;
}

function Harmony({ chords, active, song, position, pitches, variant, onChord, onAudition }: {
  chords: Chord[];
  active: number;
  song: Song;
  position: number;
  pitches: { pitch: number; held: boolean }[];
  variant: StudyVariant;
  onChord: (chord: Chord) => void;
  onAudition: (pitches: number[]) => void;
}) {
  const current = pitches.length > 0 ? chords[active] : undefined;
  const progression = useRef<HTMLDivElement>(null);
  const symbolText = useRef<HTMLParagraphElement>(null);
  const symbol = current?.symbol;
  const tones = current?.tones.join(" ");
  const intervals = current?.intervals.join(" ");
  const next = active >= 0 ? active + 1 : chords.findIndex((chord) => chord.start > position);
  const previous = active >= 0 ? active - 1 : (next < 0 ? chords.length : next) - 1;
  const context = active >= 0 ? active : Math.max(0, previous, next - 1);
  const first = Math.max(0, Math.min(context - 1, chords.length - 7));
  const cells = chords.slice(first, first + 7);

  useEffect(() => {
    const ribbon = progression.current;
    const step = ribbon?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!ribbon || !step) return;
    if (step.offsetLeft < ribbon.scrollLeft || step.offsetLeft + step.offsetWidth > ribbon.scrollLeft + ribbon.clientWidth) {
      ribbon.scrollLeft = step.offsetLeft;
    }
  }, [active, current, variant]);

  useLayoutEffect(() => {
    const text = symbolText.current;
    const slot = text?.parentElement;
    if (!text || !slot) return;

    function fit(text: HTMLParagraphElement, slot: HTMLElement) {
      // Layout width stays intrinsic when the rendered symbol is scaled.
      const scale = Math.min(1, slot.clientWidth / (text.offsetWidth + 1));
      text.style.setProperty("--symbol-scale", String(scale));
    }
    fit(text, slot);
    const observer = new ResizeObserver(() => fit(text, slot));
    observer.observe(text);
    observer.observe(slot);
    return () => observer.disconnect();
  }, [symbol]);

  const navigation = chords.length > 0 && (
    <div role="group" aria-label="Navigate chords" className={styles.chordNav}>
      <button type="button" className={styles.iconButton} aria-label="Previous chord" title="Previous chord" disabled={previous < 0} onClick={() => onChord(chords[previous])}><Icon name="left" size={16} /></button>
      <button type="button" className={styles.iconButton} aria-label="Next chord" title="Next chord" disabled={next < 0 || next >= chords.length} onClick={() => onChord(chords[next])}><Icon name="right" size={16} /></button>
    </div>
  );

  const soundingNotes = (
    <div className={styles.soundingDetail}>
      <h3 id="study-sounding-notes" className={styles.readoutLabel}>Notes at playhead</h3>
      <ul aria-label="Notes at playhead" tabIndex={0}>
        {pitches.length > 0 ? pitches.map(({ pitch, held }) => (
          <li key={pitch}><span>{chordSpelling(pitch, current)}</span>{held && <small>Pedal</small>}</li>
        )) : <li>No notes sounding</li>}
      </ul>
    </div>
  );

  return (
    <section className={styles.harmony} data-variant={variant} aria-label="Harmony">
      <div className={styles.chordReadout}>
        <div className={styles.readoutMain}>
          <h2 className={styles.readoutLabel}>Chord estimate</h2>
          <div className={styles.symbolSlot}>
            {current ? (
              <p ref={symbolText} className={styles.chordSymbol} data-long={current.symbol.length - current.root.length > 4} aria-label={current.symbol}>
                {current.root}<span>{current.symbol.slice(current.root.length)}</span>
              </p>
            ) : <p className={styles.emptyChord}>{pitches.length > 0 ? "No clear chord" : "Silence"}</p>}
          </div>
          <div className={styles.chordSub}>
            {current && <>
              <span title={current.quality}>{current.quality}</span>
              <button type="button" className={styles.listenButton} onClick={() => onAudition(current.pitches)}><Icon name="volume" size={15} /> Listen</button>
            </>}
          </div>
        </div>
        <dl className={styles.chordTones}>
          <div><dt>Position</dt><dd>{current ? positionLabel(current) : "—"}</dd></div>
          <div><dt>Root</dt><dd className={current ? styles.rootTone : undefined}>{current?.root ?? "—"}</dd></div>
          <div><dt>Notes</dt><dd title={tones}>{tones ?? "—"}</dd></div>
          <div><dt>Intervals</dt><dd title={intervals}>{intervals ?? "—"}</dd></div>
        </dl>
      </div>
      {variant === "roll" ? (
        <>{navigation}{soundingNotes}</>
      ) : (
        <div className={styles.stageHarmonyDetail}>
          {cells.length > 0 && (
            <div className={styles.progression}>
              <div className={styles.progressionHeader}><h2>Progression</h2>{navigation}</div>
              <div ref={progression} className={styles.chordSteps}>
                {cells.map((chord, index) => {
                  const id = first + index;
                  const bar = song.bpm ? chord.start * song.bpm / 240 : null;
                  const time = bar !== null && Math.abs(bar - Math.round(bar)) < .03 ? `Bar ${Math.round(bar) + 1}` : timeLabel(chord.start, true);
                  return (
                    <button type="button" key={chord.start} aria-current={current && active === id ? true : undefined} onClick={() => onChord(chord)} aria-label={`Seek to ${chord.symbol} at ${time}`} title={`${chord.symbol} · ${time}`}>
                      <strong>{chord.symbol}</strong>
                      <small>{time}</small>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {soundingNotes}
        </div>
      )}
    </section>
  );
}

const fullKeyboardMedia = "(min-width: 1180px)";
function subscribeKeyboardWidth(listener: () => void) {
  const media = window.matchMedia(fullKeyboardMedia);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

export function StudyWorkspace({ initialFullKeyboard, initialVariant, initialImport = false }: {
  initialFullKeyboard: boolean | null;
  initialVariant: StudyVariant;
  initialImport?: boolean;
}) {
  const [variant, setVariant] = useState(initialVariant);
  const { song, openSong, notice, actOnNotice, dismissNotice } = useStudySong();
  const [showImport, setShowImport] = useState(initialImport);
  const [keyboardOverride, setFullKeyboard] = useState(initialFullKeyboard);
  const wideViewport = useSyncExternalStore(
    subscribeKeyboardWidth,
    () => window.matchMedia(fullKeyboardMedia).matches,
    () => false,
  );
  const fullKeyboard = keyboardOverride ?? wideViewport;
  const [selection, setSelection] = useState<{ songId: string; note: Note }>();
  const [preview, setPreview] = useState<number[]>([]);
  const [keyboardReveal, setKeyboardReveal] = useState<{ pitch?: number }>();
  const initButton = useRef<HTMLButtonElement>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const player = usePlayer(song);
  const toggle = player.toggle;
  const chords = useMemo(() => analyzeChords(song), [song]);
  const keyRegions = useMemo(() => estimateKeys(song, chords), [song, chords]);
  const prepared = useMemo(() => prepareNotes(song), [song]);
  const selected = selection?.songId === song.id ? selection.note : undefined;
  const active = chordIndexAt(chords, player.position);
  const activeNotes = new Map<string, "pressed" | "held">();
  const activePitches = new Map<number, "pressed" | "held">();

  for (const note of prepared.between(player.position, player.position + 0.00001)) {
    if (note.start > player.position) continue;
    const activity = player.position < note.end ? "pressed" : "held";
    activeNotes.set(note.id, activity);
    if (activePitches.get(note.pitch) !== "pressed") activePitches.set(note.pitch, activity);
  }
  const soundingPitches = Array.from(activePitches, ([pitch, state]) => ({ pitch, held: state === "held" })).sort((a, b) => a.pitch - b.pitch);
  if (!player.playing && !player.starting) {
    for (const pitch of preview) activePitches.set(pitch, "pressed");
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (showImport || event.repeat || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.code !== "Space") return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input:not([type='range']), textarea, select, button, a, [role='button']"))) return;
      event.preventDefault();
      toggle();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showImport, toggle]);

  useEffect(() => () => clearTimeout(previewTimer.current), []);

  function audition(pitches: number[]) {
    if (player.playing || player.starting) player.pause();
    player.audition(pitches);
    setPreview(pitches);
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(() => setPreview([]), 450);
  }

  function seekToChord(chord: Chord) {
    // Follow a detected chord into its attack when the pianist rolled the voicing.
    const attackEnd = Math.min(chord.start + 0.1, (chord.start + chord.end) / 2);
    const matchingNotes = prepared.between(chord.start, attackEnd).filter((note) => chord.pitches.includes(note.pitch));
    let mostPitches = -1;
    let position = chord.start;
    for (const instant of [chord.start, ...matchingNotes.map((note) => note.start)]) {
      if (instant < chord.start) continue;
      const sounding = new Set(matchingNotes.filter((note) => note.start <= instant && instant < note.soundEnd).map((note) => note.pitch));
      if (sounding.size > mostPitches) {
        mostPitches = sounding.size;
        position = instant;
      }
    }
    player.seek(position);
    setKeyboardReveal({});
  }

  function closeImport() {
    setShowImport(false);
    if (initialImport) {
      const url = new URL(window.location.href);
      url.searchParams.delete("import");
      window.history.replaceState(window.history.state, "", url);
    }
    requestAnimationFrame(() => initButton.current?.focus());
  }

  function switchView(view: StudyVariant) {
    if (view === variant) return;
    setVariant(view);
    const url = new URL(window.location.href);
    url.searchParams.set("view", view);
    window.history.replaceState(null, "", url);
  }

  const sourceType = song.kind === "example" ? "Example MIDI" : song.kind === "audio" ? "Piano recording" : "MIDI";
  const identity = (
    <div className={styles.sourceIdentity}>
      <Link className={styles.brand} href="/studio" aria-label="Muse studio home"><MuseMark /><span>Muse</span></Link>
      <div className={styles.songHeading}>
        <h1 title={song.title}>{song.title}</h1>
        <p>{sourceType}{song.bpm && <><span aria-hidden="true">·</span>{Math.round(song.bpm * 10) / 10} BPM</>}</p>
      </div>
    </div>
  );
  const actions = (
    <div className={styles.sourceActions}>
      <Link className={styles.iconButton} href="/study/projects">Songs</Link>
      <div className={styles.viewSwitch} role="group" aria-label="Study view">
        <button className={styles.iconButton} type="button" aria-pressed={variant === "stage"} aria-label="Stage view" title="Stage view" onClick={() => switchView("stage")}><Icon name="stage" size={17} /><span>Stage</span></button>
        <button className={styles.iconButton} type="button" aria-pressed={variant === "roll"} aria-label="Roll view" title="Roll view" onClick={() => switchView("roll")}><Icon name="roll" size={17} /><span>Roll</span></button>
      </div>
      {song.midiUrl && <a className={styles.iconButton} href={song.midiUrl} download aria-label="Download MIDI" title="Download MIDI"><Icon name="download" size={17} /></a>}
      <button ref={initButton} className={styles.importButton} type="button" aria-label="Import song" onClick={() => { player.pause(); setShowImport(true); }}><Icon name="import" size={16} /> <span>Import<span className={styles.importLong}> song</span></span></button>
    </div>
  );
  const harmony = <Harmony key="harmony" chords={chords} active={active} song={song} position={player.position} pitches={soundingPitches} variant={variant} onChord={seekToChord} onAudition={audition} />;
  const keyboard = <PianoKeyboard key="keyboard" variant={variant} bounds={prepared.bounds} full={fullKeyboard} onToggleRange={() => setFullKeyboard(!fullKeyboard)} activePitches={activePitches} selectedPitch={selected?.pitch} reveal={keyboardReveal} labelPitch={(pitch) => chordSpelling(pitch, chords[active])} onAudition={audition} />;
  const roll = (
    <PianoRoll
      key={song.id}
      song={song}
      chords={chords}
      keyRegions={keyRegions}
      onChord={seekToChord}
      variant={variant}
      bounds={prepared.bounds}
      position={player.position}
      activeNotes={activeNotes}
      selected={selected}
      visibleBetween={prepared.between}
      onSelect={(note) => {
        setSelection({ songId: song.id, note });
        setKeyboardReveal({ pitch: note.pitch });
        if (!player.playing) audition([note.pitch]);
      }}
      onSeek={player.seek}
      phrase={player.phrase}
      onPhrase={player.setPhrase}
      onAuditionPhrase={player.auditionPhrase}
    />
  );

  return (
    <div
      className={styles.workspace}
      onClick={(event) => {
        if (!event.detail || !(event.target instanceof Element) || event.target.closest("dialog")) return;
        const button = event.target.closest("button");
        if (button && document.activeElement === button) button.blur();
      }}
    >
      <header className={styles.masthead}>
        <Transport song={song} player={player} identity={identity} actions={actions} />
        {(player.soundError || player.error) && (
          <div className={styles.transportFeedback}>
            {player.soundError && <p role="alert">{player.soundError}</p>}
            {player.error && <p role="alert">{player.error}</p>}
          </div>
        )}
      </header>
      {notice && (
        <div className={styles.revisionNotice}>
          <span role={notice.failed ? "alert" : "status"}>{notice.message}</span>
          {notice.action && <button type="button" onClick={actOnNotice}>{notice.action}</button>}
          <button type="button" aria-label="Dismiss recording notice" onClick={dismissNotice}><Icon name="close" size={15} /></button>
        </div>
      )}
      <main className={styles.main} data-variant={variant} aria-label="Song study">
        {variant === "roll" ? [roll, harmony, keyboard] : [harmony, keyboard, roll]}
      </main>
      <ImportDialog open={showImport} onClose={closeImport} onSong={(next, failure) => { setPreview([]); setSelection(undefined); setKeyboardReveal({}); openSong(next, failure); }} />
    </div>
  );
}
