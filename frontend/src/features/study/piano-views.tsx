"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { pitchName, type Chord } from "./harmony";
import type { KeyRegion } from "./key-analysis";
import type { Note, PhraseRange, Song } from "./song";
import { isBlack, timeLabel } from "./study-format";
import { Icon } from "./study-icons";
import { useDuetBars } from "./use-duet-bars";
import workspaceStyles from "./study.module.css";
import styles from "./piano-views.module.css";

type Activity = "pressed" | "held";
type Variant = "stage" | "roll";

function pitchRange(low: number, high: number) {
  return Array.from({ length: high - low + 1 }, (_, index) => low + index);
}

export function PianoKeyboard({ bounds, full, onToggleRange, activePitches, selectedPitch, reveal, labelPitch, onAudition, variant = "stage" }: {
  bounds: [number, number];
  full: boolean;
  onToggleRange: () => void;
  activePitches: ReadonlyMap<number, Activity>;
  selectedPitch?: number;
  reveal?: { pitch?: number };
  labelPitch: (pitch: number) => string;
  onAudition: (pitches: number[]) => void;
  variant?: Variant;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [min, max] = bounds;
  const low = full ? 21 : Math.min(36, Math.floor(min / 12) * 12);
  const high = full ? 108 : Math.min(127, Math.max(84, Math.ceil(max / 12) * 12));
  const [focused, setFocused] = useState(60);
  const [edges, setEdges] = useState<{ left: number[]; right: number[] }>({ left: [], right: [] });
  const activePitchKey = [...activePitches.keys()].sort((a, b) => a - b).join(",");
  const pitches = pitchRange(low, high);
  const whites = pitches.filter((pitch) => !isBlack(pitch));

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    function scrollToPitches() {
      if (!element || element.scrollWidth <= element.clientWidth) return;
      const active = element.querySelectorAll<HTMLElement>('[data-activity]');
      const requested = reveal?.pitch === undefined ? null : element.querySelector<HTMLElement>(`[data-pitch="${reveal.pitch}"]`);
      const anchor = requested ?? active[0] ?? element.querySelector<HTMLElement>('[data-pitch="60"]');
      const last = requested ?? active[active.length - 1] ?? anchor;
      if (!anchor || !last) return;
      const center = (anchor.offsetLeft + last.offsetLeft + last.offsetWidth) / 2;
      element.scrollLeft = Math.max(0, Math.min(anchor.offsetLeft - 8, center - element.clientWidth / 2));
    }
    scrollToPitches();
    const observer = new ResizeObserver(scrollToPitches);
    observer.observe(element);
    return () => observer.disconnect();
  }, [low, high, reveal]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const active = activePitchKey ? activePitchKey.split(",").map(Number) : [];
    function updateEdges() {
      if (!element) return;
      const left: number[] = [];
      const right: number[] = [];
      const viewport = element.getBoundingClientRect();
      for (const pitch of active) {
        const rect = element.querySelector<HTMLElement>(`[data-pitch="${pitch}"]`)?.getBoundingClientRect();
        if (pitch < low || (rect && rect.right <= viewport.left + 2)) left.push(pitch);
        if (pitch > high || (rect && rect.left >= viewport.right - 2)) right.push(pitch);
      }
      setEdges((current) => current.left.join(",") === left.join(",") && current.right.join(",") === right.join(",")
        ? current : { left, right });
    }
    const observer = new ResizeObserver(updateEdges);
    observer.observe(element);
    element.addEventListener("scroll", updateEdges, { passive: true });
    updateEdges();
    return () => { observer.disconnect(); element.removeEventListener("scroll", updateEdges); };
  }, [activePitchKey, low, high]);

  function revealEdge(pitch: number) {
    if (pitch < low || pitch > high) {
      onToggleRange();
      return;
    }
    const element = scroller.current;
    const key = element?.querySelector<HTMLElement>(`[data-pitch="${pitch}"]`);
    if (element && key) element.scrollLeft = key.offsetLeft - (element.clientWidth - key.offsetWidth) / 2;
  }

  let whiteCount = 0;

  return (
    <section className={styles.pianoSection} data-study-part="keyboard" data-variant={variant} aria-labelledby="study-piano-label">
      <div className={styles.sectionBar}>
        <h2 id="study-piano-label"><Icon name="keyboard" /> Piano keyboard</h2>
        <div className={styles.sectionTools}>
          <span className={styles.rangeLabel}>{pitchName(low)}–{pitchName(high)}</span>
          <div className={styles.segmented} role="group" aria-label="Keyboard range">
            <button type="button" aria-pressed={!full} onClick={() => { if (full) onToggleRange(); }}>Focus</button>
            <button type="button" aria-pressed={full} onClick={() => { if (!full) onToggleRange(); }}>88 keys</button>
          </div>
        </div>
      </div>
      <div className={styles.keyboardViewport}>
        <div ref={scroller} className={styles.keyboardScroll}>
          <div
            role="group"
            aria-label="Audition piano notes. Use left and right arrows to move, and Enter to play a note."
            className={styles.keyboard}
            style={{ minWidth: whites.length * (full ? 20 : 23) }}
          >
            {pitches.map((pitch) => {
              const black = isBlack(pitch);
              const index = whiteCount;
              if (!black) whiteCount++;
              const label = labelPitch(pitch);
              const activity = activePitches.get(pitch);
              return (
                <button
                  key={pitch}
                  type="button"
                  className={black ? styles.blackKey : styles.whiteKey}
                  data-activity={activity}
                  data-pitch={pitch}
                  data-selected={selectedPitch === pitch}
                  style={{
                    left: `${(index / whites.length) * 100}%`,
                    width: `${((black ? 0.59 : 1) / whites.length) * 100}%`,
                  }}
                  tabIndex={pitch === Math.max(low, Math.min(high, focused)) ? 0 : -1}
                  aria-label={`Play ${label}`}
                  title={label}
                  onClick={(event) => { onAudition([pitch]); if (event.detail > 0) event.currentTarget.blur(); }}
                  onFocus={() => setFocused(pitch)}
                  onKeyDown={(event) => {
                    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
                    event.preventDefault();
                    const step = event.key === "ArrowRight" ? pitch + 1 : pitch - 1;
                    const dest = event.key === "Home" ? low : event.key === "End" ? high : step;
                    scroller.current?.querySelector<HTMLButtonElement>(`[data-pitch="${Math.min(high, Math.max(low, dest))}"]`)?.focus();
                  }}
                >
                  {(activity || (!black && pitch % 12 === 0)) && <span>{label}</span>}
                </button>
              );
            })}
          </div>
        </div>
        {(["left", "right"] as const).map((side) => {
          const offscreen = edges[side];
          if (!offscreen.length) return null;
          const label = offscreen.length === 1 ? labelPitch(offscreen[0]) : `${offscreen.length} notes`;
          const description = `Reveal sounding ${offscreen.map(labelPitch).join(", ")} to the ${side}`;
          return (
            <button
              key={side}
              className={styles.keyboardEdge}
              data-side={side}
              type="button"
              aria-label={description}
              title={description}
              onClick={() => revealEdge(side === "left" ? offscreen.at(-1)! : offscreen[0])}
            >
              {side === "left" && <Icon name="left" size={12} />}
              {label}
              {side === "right" && <Icon name="right" size={12} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function PianoRoll({
  song, bounds, position, activeNotes, selected, visibleBetween, onSelect, onSeek, variant = "stage", chords = [], keyRegions, onChord, phrase, onPhrase, onAuditionPhrase,
}: {
  song: Song;
  bounds: [number, number];
  position: number;
  activeNotes: ReadonlyMap<string, Activity>;
  selected?: Note;
  visibleBetween: (start: number, end: number) => Note[];
  onSelect: (note: Note) => void;
  onSeek: (time: number) => void;
  variant?: Variant;
  chords?: Chord[];
  keyRegions: KeyRegion[];
  onChord?: (chord: Chord) => void;
  phrase: PhraseRange | null;
  onPhrase: (phrase: PhraseRange | null) => void;
  onAuditionPhrase: () => void;
}) {
  const division = 2;
  const baseSpan = division * 2;
  const [zoom, setZoom] = useState(() => {
    const overview = Math.ceil(Math.log2(song.duration / baseSpan));
    const noteSpan = 175 * song.duration / Math.max(1, song.notes.length);
    const chordSpan = 14 * song.duration / Math.max(1, chords.length);
    const comfortable = Math.floor(Math.log2(Math.max(4, Math.min(noteSpan, chordSpan)) / baseSpan));
    return Math.max(-2, Math.min(2, overview, comfortable));
  });
  const horizScroll = useRef<HTMLDivElement>(null);
  const timeline = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLSpanElement>(null);
  const chordTrack = useRef<HTMLDivElement>(null);
  const pitchRail = useRef<HTMLDivElement>(null);
  const span = Math.max(0.01, Math.min(song.duration, baseSpan * 2 ** zoom));
  const scaleLabel = `${Number(span.toPrecision(3))}s`;
  const windowStart = Math.floor(Math.min(position, Math.max(0, song.duration - 0.00001)) / span) * span;
  const notes = useMemo(() => visibleBetween(windowStart, windowStart + span), [span, visibleBetween, windowStart]);
  const focusId = notes.some((note) => note.id === selected?.id) ? selected?.id : notes[0]?.id;
  const low = Math.max(0, Math.min(bounds[0] - 2, 55));
  const high = Math.min(127, Math.max(bounds[1] + 2, 72));
  const pitches = pitchRange(low, high).reverse();
  const windowEnd = Math.min(song.duration, windowStart + span);
  const visibleKeys = useMemo(() => keyRegions.filter(key => key.start < windowEnd && key.end > windowStart),
    [keyRegions, windowStart, windowEnd]);
  const showChords = variant === "roll" && Boolean(onChord);
  const visibleChords = useMemo(() => showChords
    ? chords.filter((chord) => chord.start < windowEnd && chord.end > windowStart)
    : [], [chords, showChords, windowStart, windowEnd]);
  const { barStarts, duration } = song;
  const estimatedBars = useDuetBars(song);
  const estimated = !barStarts?.length && Boolean(estimatedBars?.length);
  const bars = useMemo(() => barStarts?.length
    ? barStarts.map((start, index) => ({ start, end: barStarts[index + 1] ?? duration, number: index + 1 }))
    : estimatedBars ?? [], [barStarts, duration, estimatedBars]);
  const rulerHasBars = useMemo(() => bars.some(bar => bar.start < windowEnd && bar.end > windowStart),
    [bars, windowEnd, windowStart]);
  const rulerLabel = !rulerHasBars ? "Time in seconds" : estimated ? "Estimated bars from DuET"
    : song.kind === "midi" ? "Bars from MIDI tempo and time signatures" : "Authored example bars";
  const rulerLabelId = useId();
  const rulerTicks = useMemo(() => {
    const ticks: { time: number; label?: string }[] = [];
    if (rulerHasBars) {
      const tickGap = span * 0.02;
      let lastTick = -Infinity;
      let lastLabel = -Infinity;
      for (const [index, { start, end, number }] of bars.entries()) {
        if (start >= windowEnd) break;
        if (start >= windowStart && start - lastTick >= tickGap) {
          const labelFits = start - lastLabel >= span * 0.1 && windowStart + span - start >= span * 0.05;
          const label = labelFits ? (number === 0 ? "Pickup" : String(number)) : undefined;
          ticks.push({ time: start, label });
          lastTick = start;
          if (labelFits) lastLabel = start;
        }
        // Show the supported end of a detached bar without marking the gap as a new bar.
        const next = bars[index + 1];
        if (end >= windowStart && end < windowEnd && end - lastTick >= tickGap &&
          (!next || next.start - end >= tickGap)) {
          ticks.push({ time: end });
          lastTick = end;
        }
      }
    } else {
      ticks.push({ time: windowStart, label: timeLabel(windowStart, span < 4) });
      const firstTick = (Math.floor(windowStart / division) + 1) * division;
      for (let time = firstTick; time < windowEnd; time += division) {
        ticks.push({ time, label: timeLabel(time, span < 4) });
      }
    }
    return ticks;
  }, [bars, rulerHasBars, span, windowEnd, windowStart]);
  const candidate = bars.findLast(bar => bar.start <= position);
  const bar = candidate && (position < candidate.end || position === duration && candidate.end === duration)
    ? candidate : undefined;
  const barLabel = bar && `${estimated ? "estimated " : ""}${bar.number === 0 ? "pickup" : `bar ${bar.number}`}`;
  const phraseStart = phrase?.start ?? 0;
  const phraseEnd = phrase?.end ?? song.duration;
  const percentAt = (time: number) => ((time - windowStart) / span) * 100;
  const playheadPercent = ((position - windowStart) / span) * 100;

  useLayoutEffect(() => {
    const track = chordTrack.current;
    if (!track) return;
    const buttons = track.querySelectorAll<HTMLButtonElement>("button");
    const measure = () => {
      for (const button of buttons) {
        const label = button.firstElementChild as HTMLElement | null;
        if (label) button.dataset.labelFits = String(label.offsetWidth + 11 <= button.clientWidth);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    let disposed = false;
    void document.fonts.ready.then(() => { if (!disposed) measure(); });
    return () => { disposed = true; observer.disconnect(); };
  }, [visibleChords]);

  useLayoutEffect(() => {
    const rail = pitchRail.current;
    if (!rail) return;
    const selection = rail.querySelector<HTMLElement>('[data-selected="true"]');
    if (!selection) return;
    const octaveLabels = rail.querySelectorAll<HTMLElement>('[data-selected="false"]');
    const measure = () => {
      for (const label of octaveLabels) {
        const separation = Math.abs(label.offsetTop - selection.offsetTop);
        label.dataset.collides = String(separation < (label.offsetHeight + selection.offsetHeight) / 2);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(rail);
    return () => {
      observer.disconnect();
      for (const label of octaveLabels) delete label.dataset.collides;
    };
  }, [high, low, selected?.pitch]);

  useEffect(() => {
    const viewport = horizScroll.current;
    const cursor = playhead.current;
    if (!viewport || !cursor || viewport.scrollWidth <= viewport.clientWidth) return;
    const cursorLeft = cursor.getBoundingClientRect().left - viewport.getBoundingClientRect().left + viewport.scrollLeft;
    if (cursorLeft > viewport.scrollLeft + viewport.clientWidth - 44) {
      viewport.scrollLeft = cursorLeft - 76;
    } else if (cursorLeft < viewport.scrollLeft + 40) {
      viewport.scrollLeft = Math.max(0, cursorLeft - 76);
    }
  }, [playheadPercent]);

  return (
    <section className={styles.rollSection} data-study-part="roll" data-variant={variant} aria-labelledby="study-roll-label">
      <div className={styles.sectionBar}>
        <h2 id="study-roll-label"><Icon name="roll" /> Piano roll</h2>
        <div className={styles.sectionTools}>
          <div className={styles.zoomGroup} role="group" aria-label="Timeline zoom">
            <button type="button" className={workspaceStyles.iconButton} title="Zoom out" aria-label="Zoom out" disabled={zoom >= 3 || span >= song.duration} onClick={() => setZoom(zoom + 1)}><Icon name="minus" size={16} /></button>
            <span aria-live="polite">{scaleLabel}</span>
            <button type="button" className={workspaceStyles.iconButton} title="Zoom in" aria-label="Zoom in" disabled={zoom <= -2} onClick={() => setZoom(zoom - 1)}><Icon name="plus" size={16} /></button>
          </div>
        </div>
      </div>
      <details className={styles.phrase}>
        <summary>{phrase ? `Phrase ${timeLabel(phrase.start, true)}–${timeLabel(phrase.end, true)}` : "Select phrase"}</summary>
        <div>
          {bar && <button type="button" disabled={bar.end - bar.start < .05}
            onClick={() => onPhrase({ start: bar.start, end: bar.end })}>Select {barLabel}</button>}
          {phrase && bar && bar.end > phrase.end && <button type="button"
            onClick={() => onPhrase({ start: phrase.start, end: bar.end })}>Extend through {barLabel}</button>}
          <button type="button" disabled={phraseEnd - position < .05}
            onClick={() => onPhrase({ start: position, end: phraseEnd })}>Start at playhead</button>
          <button type="button" disabled={position - phraseStart < .05}
            onClick={() => onPhrase({ start: phraseStart, end: position })}>End at playhead</button>
          {phrase && <><button type="button" onClick={onAuditionPhrase}>Play phrase loop</button>
            <button type="button" onClick={() => onPhrase(null)}>Clear phrase</button></>}
        </div>
      </details>
      <div ref={horizScroll} className={styles.rollScroll}>
        <div ref={timeline} className={styles.timeline} data-chords={variant === "roll"} data-keys={keyRegions.length > 0}>
          <div className={styles.pitchHead} title={rulerLabel}>
            <span aria-hidden="true">{rulerHasBars ? (estimated ? "≈BAR" : "BAR") : "SEC"}</span>
            <span className="sr-only" id={rulerLabelId}>{rulerLabel}</span>
          </div>
          <div className={styles.ruler} data-estimated={rulerHasBars && estimated || undefined}>
            {phrase && phrase.start < windowEnd && phrase.end > windowStart && (
              <div className={styles.phraseBand} aria-hidden="true" style={{
                left: `${Math.max(0, percentAt(phrase.start))}%`,
                right: `${100 - Math.min(100, percentAt(phrase.end))}%`,
              }} />
            )}
            {rulerTicks.map((tick) => (
              <span key={tick.time} className={styles.rulerTick} aria-hidden="true" style={{ left: `${percentAt(tick.time)}%` }}>{tick.label}</span>
            ))}
            <input
              type="range"
              min={windowStart}
              max={windowStart + span < song.duration ? windowStart + span - 0.00001 : song.duration}
              step="0.01"
              value={position}
              aria-label="Seek within visible piano roll"
              aria-describedby={rulerLabelId}
              aria-valuetext={timeLabel(position, true)}
              onChange={(event) => onSeek(Math.min(song.duration, Number(event.currentTarget.value)))}
            />
          </div>
          {keyRegions.length > 0 && (
            <>
              <span className={styles.keyHead} title="Estimated key">Key</span>
              <div className={styles.keyTrack} role="group" aria-label="Estimated keys">
                {visibleKeys.map(region => {
                  const left = Math.max(0, percentAt(region.start));
                  const right = Math.min(100, percentAt(region.end));
                  const name = `${region.tonic} ${region.mode}`;
                  const description = `Estimated ${name} · ${timeLabel(region.start, true)} – ${timeLabel(region.end, true)}`;
                  return (
                    <button key={region.start} type="button" title={description}
                      aria-label={`Seek to ${description}`}
                      aria-current={position >= region.start && position < region.end || undefined}
                      style={{ left: `${left}%`, width: `${right - left}%` }}
                      onClick={() => onSeek(region.start)}>
                      <span>{name}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
          {variant === "roll" && (
            <>
              <span className={styles.chordHead}>Chords</span>
              <div ref={chordTrack} className={styles.chordTrack} role="group" aria-label="Chords along the piano roll">
                {visibleChords.map((chord) => {
                  const left = Math.max(0, percentAt(chord.start));
                  const right = Math.min(100, percentAt(chord.end));
                  const atPlayhead = position >= chord.start && position < chord.end;
                  const family = chord.quality.startsWith("Minor") ? "minor"
                    : chord.quality.startsWith("Dominant") ? "dominant"
                    : chord.quality.startsWith("Major") ? "major" : "other";
                  return (
                    <button
                      key={chord.start}
                      type="button"
                      className={styles.chordSpan}
                      style={{ left: `${left}%`, width: `${right - left}%` }}
                      data-family={family}
                      aria-current={atPlayhead || undefined}
                      aria-label={`Seek to ${chord.symbol} at ${timeLabel(chord.start, true)}`}
                      title={`${chord.symbol} · ${timeLabel(chord.start, true)}`}
                      onClick={(event) => { onChord?.(chord); if (event.detail > 0) event.currentTarget.blur(); }}
                    >
                      <span>{chord.symbol}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <div ref={pitchRail} className={styles.pitchRail} aria-hidden="true">
            {pitches.filter((pitch) => pitch % 12 === 0 || pitch === selected?.pitch).map((pitch) => (
              <span
                key={pitch}
                data-selected={pitch === selected?.pitch}
                style={{ top: `${((high - pitch + .5) / pitches.length) * 100}%` }}
              >
                {pitchName(pitch)}
              </span>
            ))}
          </div>
          <div className={styles.track}>
            {variant === "roll" && <div className={styles.octaves} aria-hidden="true">
              {pitches.filter((pitch) => pitch % 24 === 11 || (pitch === high && Math.floor(high / 12) % 2 === 0)).map((pitch) => (
                <div
                  key={pitch}
                  style={{
                    top: `${((high - pitch) / pitches.length) * 100}%`,
                    height: `${((pitch - Math.max(low, pitch - pitch % 12) + 1) / pitches.length) * 100}%`,
                  }}
                />
              ))}
            </div>}
            <div
              role="group"
              aria-label="MIDI notes. Use arrow keys to move between notes."
              className={styles.midiNotes}
              onClick={(event) => {
                if (!event.detail || (event.target instanceof HTMLElement && event.target.closest("button"))) return;
                let closest: Note | undefined;
                const touch = typeof PointerEvent !== "undefined" && event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === "touch";
                let shortest = touch ? 14 : 8;
                for (const button of event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-roll-note]")) {
                  const bounds = button.getBoundingClientRect();
                  const dx = Math.max(bounds.left - event.clientX, 0, event.clientX - bounds.right);
                  const dy = Math.max(bounds.top - event.clientY, 0, event.clientY - bounds.bottom);
                  const distance = Math.hypot(dx, dy);
                  if (distance < shortest) {
                    shortest = distance;
                    closest = notes[Number(button.dataset.rollNote)];
                  }
                }
                if (closest) onSelect(closest);
              }}
            >
              {notes.map((note, index) => {
                const activity = activeNotes.get(note.id);
                const label = pitchName(note.pitch);
                const left = Math.max(0, percentAt(note.start));
                const right = Math.min(100, percentAt(note.end));
                const soundRight = Math.min(100, percentAt(note.soundEnd));
                return (
                  <button
                    key={note.id}
                    className={styles.midiNote}
                    type="button"
                    data-roll-note={index}
                    data-activity={activity}
                    aria-pressed={selected?.id === note.id}
                    tabIndex={focusId === note.id ? 0 : -1}
                    aria-label={`${label}, starts ${timeLabel(note.start, true)}, velocity ${note.velocity}`}
                    title={`${label} · ${timeLabel(note.start, true)} · velocity ${note.velocity}`}
                    style={{
                      left: `${left}%`,
                      width: `${soundRight - left}%`,
                      top: `${((high - note.pitch) / pitches.length) * 100}%`,
                      height: `${100 / pitches.length}%`,
                    }}
                    onClick={(event) => { onSelect(note); if (event.detail > 0) event.currentTarget.blur(); }}
                    onKeyDown={(event) => {
                      if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
                      event.preventDefault();
                      const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? index + 1 : index - 1;
                      const dest = event.key === "Home" ? 0 : event.key === "End" ? notes.length - 1 : step;
                      timeline.current?.querySelector<HTMLButtonElement>(`[data-roll-note="${dest}"]`)?.focus();
                    }}
                  >
                    <span
                      style={{
                        width: `${(100 * Math.max(0, right - left)) / (soundRight - left || 1)}%`,
                        opacity: variant === "roll" && !activity && selected?.id !== note.id ? .56 + note.velocity / 289 : undefined,
                      }}
                    />
                  </button>
                );
              })}
            </div>
            {!song.notes.length && <p className={styles.emptyRoll}>This song contains no playable notes.</p>}
          </div>
          <div className={styles.cursorLane} aria-hidden="true">
            <span ref={playhead} className={styles.playhead} style={{ left: `${playheadPercent}%` }} />
          </div>
        </div>
      </div>
      <div className={styles.inspector}>
        <span className={styles.inspectorTitle}>Note inspector</span>
        {selected ? (
          <dl>
            <div><dt>Pitch</dt><dd className={styles.selectedPitch}>{pitchName(selected.pitch)}</dd></div>
            <div><dt>Start</dt><dd><button type="button" className={styles.timeLink} title="Seek to note" aria-label={`Seek to note at ${timeLabel(selected.start, true)}`} onClick={() => onSeek(selected.start)}>{timeLabel(selected.start, true)}</button></dd></div>
            <div><dt>Duration</dt><dd>{(selected.end - selected.start).toFixed(2)} s</dd></div>
            <div><dt>Velocity</dt><dd>{selected.velocity}</dd></div>
          </dl>
        ) : <span className={styles.inspectorHint}>Select a note to inspect it.</span>}
        <span className={styles.keyboardHint}><kbd>Space</kbd> Play / pause</span>
      </div>
    </section>
  );
}
