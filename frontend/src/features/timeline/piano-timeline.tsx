"use client";

import { useId, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import type { Song } from "@/session/song";
import type { Chord } from "@/session/harmony";
import type { PlaybackSource } from "@/session/player";
import { timeLabel } from "@/session/format";
import type { Waveform } from "@/session/waveform";
import type { StudyHarmony, StudyTiming } from "@/session/study-context";
import { studyMarks } from "./study-marks";
import type { LoopControl } from "./loop-marker";
import { TimeRuler } from "./time-ruler";
import { timelineMarks } from "./timeline-marks";
import { WaveformClip } from "./waveform-clip";
import { NoteLane, type NoteLaneProps } from "./note-lane";
import { Icon } from "@/design-system/icons";
import { IconButton, LevelSlider } from "@/design-system/primitives";
import styles from "./piano-timeline.module.css";

export type PianoTimelineProps = NoteLaneProps & Pick<Song, "bpm" | "tempoMap"> & {
  label?: string;
  duration?: number;
  fitSong?: () => void;
  zoomBy?: (delta: number, anchor: number) => void;
  loopControl?: LoopControl;
  zoomReset?: number;
  followPlayhead?: () => void;
  scrollByTime?: (delta: number) => void;
  source: PlaybackSource;
  waveform?: Waveform;
  chords: Chord[];
  timing?: StudyTiming;
  harmony?: StudyHarmony;
  showChords: boolean;
  seek: (time: number) => void;
  seekInView?: (time: number) => void;
  volume: number;
  toggleMute: () => void;
  setVolume: (value: number) => void;
  divider?: ReactNode;
};

type WindowProps = Pick<PianoTimelineProps, "start" | "seconds" | "position" | "seek">;

function TrackRail({ source, volume, setVolume, toggleMute, divider }: Pick<PianoTimelineProps,
  "source" | "volume" | "setVolume" | "toggleMute" | "divider">) {
  const piano = source === "midi";
  const label = piano ? "Grand piano" : "Recording";
  return (
    <div className={styles.rail} role="group" aria-label="Tracks">
      <div className={styles.instrument}>
        <div className={styles.sourceIcon}><Icon name={piano ? "keyboard" : "waveform"} size={24}/></div>
        <strong>{label}</strong>
        <div className={styles.level}>
          <IconButton icon="mute" size={15} label={piano ? "Mute piano" : "Mute recording"}
            pressed={!volume} onClick={toggleMute} />
          <LevelSlider label={piano ? "Piano level" : "Recording level"} value={volume} onChange={setVolume} />
        </div>
      </div>
      {divider}
    </div>
  );
}

function ChordRibbon({ chords, start, seconds, seek, position, study, harmony }:
  WindowProps & Pick<PianoTimelineProps, "chords" | "study" | "harmony">) {
  const end = start + seconds;
  const visible = useMemo(() => chords.filter(c => c.end > start && c.start < end), [chords, start, end]);
  const ribbon = useRef<HTMLDivElement>(null);
  const description = useId();
  useLayoutEffect(() => {
    // Both sizes keep their intrinsic width. Changing which one is visible
    // never resizes the observed boxes or changes the chord's time span.
    const observer = new ResizeObserver(entries => {
      const buttons = new Set(entries.map(({ target }) => target.closest("button")!));
      const fits = Array.from(buttons, button => {
        const [full, compact] = button.children;
        const width = button.getBoundingClientRect().width;
        const fit = full.getBoundingClientRect().width <= width ? "full"
          : compact.getBoundingClientRect().width <= width ? "compact" : "marker";
        return { button, fit };
      });
      for (const { button, fit } of fits) button.dataset.fit = fit;
    });
    ribbon.current!.querySelectorAll("button, button > *").forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div ref={ribbon} className={styles.chords} role="group" aria-label="Chord timeline">
      {visible.map(chord => {
        const from = Math.max(start, chord.start);
        const left = (from - start) / seconds * 100;
        const width = (Math.min(end, chord.end) - from) / seconds * 100;
        const center = left + width / 2;
        const degree = harmony?.labels.get(chord);
        const label = chord.symbol + " at " + timeLabel(chord.start, true);
        const detailId = degree ? description + "-" + chord.start : undefined;
        return (
          <div key={chord.start}>
            <button type="button" aria-label={label} aria-describedby={detailId}
              aria-current={position >= chord.start && position < chord.end}
              style={{ left: left + "%", width: width + "%" }}
              onClick={() => seek(chord.start)}>
              <span className={styles.fullChord}>
                <strong>{chord.symbol}</strong>
                {study && <span>{degree?.numeral}</span>}
              </span>
              <strong className={styles.compactChord}>{chord.symbol}</strong>
            </button>
            <span className={styles.chordHint} aria-hidden="true"
              style={{ left: center + "%", transform: "translateX(-" + center + "%)" }}>
              {chord.symbol}{degree && " · " + degree.numeral}
            </span>
            {degree && <span hidden id={detailId}>{degree.numeral} in {degree.key}</span>}
          </div>
        );
      })}
    </div>
  );
}

export function PianoTimeline(props: PianoTimelineProps) {
  const { waveform, study, position, seek, start, seconds, chords, showChords } = props;
  const tracks = useRef<HTMLElement>(null);
  const shortcuts = useId();
  useLayoutEffect(() => {
    const element = tracks.current;
    if (!element) return;
    // React wheel handlers are passive, so cancel the browser scroll here.
    function preventScroll(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) event.preventDefault();
    }
    element.addEventListener("wheel", preventScroll, { passive: false });
    return () => element.removeEventListener("wheel", preventScroll);
  }, []);

  const gesture = useRef({ frame: 0, remaining: 0, anchor: .5 });
  const zoom = useRef(props.zoomBy);
  useLayoutEffect(() => { zoom.current = props.zoomBy; });
  useLayoutEffect(() => {
    const state = gesture.current;
    // Drop the pending wheel motion on seek, reset, playback changes and view switches.
    return () => {
      cancelAnimationFrame(state.frame);
      state.frame = state.remaining = 0;
    };
  }, [study, props.zoomReset]);

  function animateZoom() {
    const state = gesture.current;
    const step = Math.abs(state.remaining) < 1 ? state.remaining : state.remaining * .28;
    state.remaining -= step;
    zoom.current?.(step, state.anchor);
    state.frame = state.remaining ? requestAnimationFrame(animateZoom) : 0;
  }

  const { bpm, tempoMap } = props;
  const marks = useMemo(() => timelineMarks({ start, seconds, bpm, tempoMap }), [start, seconds, bpm, tempoMap]);
  const { timing, harmony } = props;
  const { grid, ruler, bands } = useMemo(() => studyMarks(start, seconds, marks, timing, harmony),
    [start, seconds, marks, timing, harmony]);
  const anchor = position >= start && position < start + seconds ? (position - start) / seconds : .5;
  function stepZoom(direction: "in" | "out") {
    stopZoom();
    props.zoomBy?.((direction === "in" ? -1 : 1) * 400 * Math.LN2, anchor);
  }
  const showRibbon = showChords && chords.length > 0;
  function stopZoom() {
    const state = gesture.current;
    cancelAnimationFrame(state.frame);
    state.frame = state.remaining = 0;
  }
  return (
    <section ref={tracks} tabIndex={props.followPlayhead ? 0 : undefined}
      aria-describedby={props.followPlayhead ? shortcuts : undefined}
      onKeyDown={event => {
        if (!props.followPlayhead || event.target !== event.currentTarget || event.altKey || event.metaKey || event.ctrlKey) return;
        switch (event.key) {
          case "ArrowLeft": props.scrollByTime?.(-seconds / 4); break;
          case "ArrowRight": props.scrollByTime?.(seconds / 4); break;
          case "+":
          case "=": stepZoom("in"); break;
          case "-": stepZoom("out"); break;
          case "Home": props.followPlayhead(); break;
          default: return;
        }
        event.preventDefault();
        stopZoom();
      }}
      onWheel={event => {
        if (!props.scrollByTime || event.ctrlKey || event.metaKey ||
          event.currentTarget.querySelector('[data-dragging="true"]')) return;
        if (!event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
          const ruler = event.currentTarget.querySelector<HTMLElement>(`.${styles.ruler}`)?.getBoundingClientRect();
          if (!ruler?.width || !props.zoomBy) return;
          const state = gesture.current;
          const delta = event.deltaY * (event.deltaMode === 0 ? 1 : 32);
          if (state.remaining * delta < 0) state.remaining = 0;
          state.remaining += delta;
          state.anchor = Math.max(0, Math.min(1, (event.clientX - ruler.left) / ruler.width));
          if (!state.frame) state.frame = requestAnimationFrame(animateZoom);
          return;
        }
        const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
        const width = event.currentTarget.querySelector<HTMLElement>(`.${styles.ruler}`)?.clientWidth;
        if (!delta || !width) return;
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1;
        props.scrollByTime(delta * unit * seconds / width);
      }} className={styles.timeline} data-study={study} data-waveform={!!waveform} data-chords={showRibbon} data-context={bands.length > 0} data-loop-marker={!!props.loopControl} aria-label={props.label ?? "Timeline"}>
      {props.followPlayhead && <span id={shortcuts} hidden>Left and right pan. Plus and minus zoom. Home follows the playhead.</span>}
      {bands.length > 0 && <>
        <div className={styles.heading} aria-hidden="true"/>
        <div className={styles.context} role="group" aria-label="Key and tempo">
          {bands.map(band => (
            <div key={band.start} data-key={!!band.key}
              title={[band.key && "Estimated key · " + band.key, band.tempo].filter(Boolean).join(" · ")}
              style={{ left: (band.start - start) / seconds * 100 + "%", width: (band.end - band.start) / seconds * 100 + "%" }}>
              {band.key && <strong>{band.key}</strong>}
              {band.tempo && <span>{band.tempo}</span>}
            </div>
          ))}
        </div>
      </>}
      {showRibbon && <>
        <div className={styles.heading} aria-hidden="true"><Icon name="music" size={15}/></div>
        <ChordRibbon {...props}/>
      </>}
      {!study && props.zoomBy && props.fitSong ? (
        <div className={styles.tools} role="group" aria-label="Timeline zoom">
          <div className={styles.steps}>
            <IconButton label="Zoom out" icon="minus" size={16} disabled={seconds === props.duration}
              onClick={() => stepZoom("out")}/>
            <IconButton label="Zoom in" icon="plus" size={16} disabled={seconds <= 1}
              onClick={() => stepZoom("in")}/>
          </div>
          <button type="button" aria-label="Fit whole song" title="Fit whole song" disabled={seconds === props.duration}
            onClick={() => { stopZoom(); props.fitSong?.(); }}>
            <Icon name="fit" size={16}/><span>Fit</span>
          </button>
        </div>
      ) : <div className={styles.heading} aria-hidden="true"/>}
      <TimeRuler key={String(study)} className={styles.ruler} start={start} seconds={seconds}
        position={position} marks={ruler} loopControl={props.loopControl} stopZoom={stopZoom} seek={props.seekInView ?? seek}/>
      {study ? <div/> : <TrackRail {...props}/>}
      <div className={styles.lane}>
        {!waveform ? <NoteLane {...props}/> : waveform.state === "ready" ? (
          <div className={styles.grid}>
            <WaveformClip waveform={waveform} start={start} seconds={seconds} label="Recording waveform"/>
          </div>
        ) : (
          <div className={styles.empty} role="status">
            {waveform.state === "loading" ? "Loading waveform…" : "Waveform unavailable"}
          </div>
        )}
        {grid.map(mark => (
          <div key={mark.at} aria-hidden="true" className={styles.beat} style={{ left: mark.left + "%" }}/>
        ))}
      </div>
    </section>
  );
}
