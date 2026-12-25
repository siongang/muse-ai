"use client";

import { useId, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import type { Song } from "@/session/song";
import type { Chord } from "@/session/harmony";
import type { PlaybackSource } from "@/session/player";
import { timeLabel } from "@/session/format";
import type { Waveform } from "@/session/waveform";
import { WaveformClip } from "./waveform-clip";
import { NoteLane, type NoteLaneProps } from "./note-lane";
import { Icon } from "@/design-system/icons";
import { IconButton, LevelSlider } from "@/design-system/primitives";
import styles from "./piano-timeline.module.css";

export type PianoTimelineProps = NoteLaneProps & Pick<Song, "bpm" | "tempoMap"> & {
  label?: string;
  zoomBy?: (delta: number, anchor: number) => void;
  zoomReset?: number;
  followPlayhead?: () => void;
  scrollByTime?: (delta: number) => void;
  source: PlaybackSource;
  waveform?: Waveform;
  chords: Chord[];
  showChords: boolean;
  seek: (time: number) => void;
  volume: number;
  toggleMute: () => void;
  setVolume: (value: number) => void;
  divider?: ReactNode;
};

type WindowProps = Pick<PianoTimelineProps, "start" | "seconds" | "position" | "seek">;

function timelineMarks({ start, seconds, bpm, tempoMap }: PianoTimelineProps) {
  const musical = !!tempoMap?.length || !!bpm;
  const marks = [];
  let origin = 0;
  let beat = 0;
  let interval = bpm ? 60 / bpm : 2 ** Math.ceil(Math.log2(seconds / 8));
  for (const change of tempoMap ?? []) {
    if (change.time > start + seconds) break;
    beat += (change.time - origin) / interval;
    origin = change.time;
    interval = change.microsecondsPerQuarter / 1e6;
  }
  // Keep the fractional beat across tempo changes, including changes mid-beat.
  const changes = (tempoMap ?? []).filter(change => change.time > start && change.time <= start + seconds);
  let index = Math.floor(beat + (start - origin) / interval);
  let changeIndex = 0;
  while (interval > 0 && marks.length < 256) {
    const at = origin + (index - beat) * interval;
    const change = changes[changeIndex];
    if (change && at >= change.time) {
      beat += (change.time - origin) / interval;
      origin = change.time;
      interval = change.microsecondsPerQuarter / 1e6;
      changeIndex++;
      continue;
    }
    if (at >= start + seconds) break;
    marks.push({ index, at, left: (at - start) / seconds * 100, label: musical ? index + 1 : Number(at.toFixed(3)) + "s" });
    index++;
  }
  return marks;
}

function TrackRail({ source, volume, setVolume, toggleMute, divider }: Pick<PianoTimelineProps,
  "source" | "volume" | "setVolume" | "toggleMute" | "divider">) {
  const audio = source === "recording";
  const piano = !audio;
  const label = piano ? "Grand piano" : "Recording";
  return (
    <div className={styles.rail}>
      <div className={styles.instrument}>
        <Icon name={piano ? "keyboard" : "volume"} size={24}/>
        <strong>{label}</strong>
        <small>{audio ? "Audio" : "MIDI"}</small>
      </div>
      <div className={styles.level}>
        <IconButton icon="mute" size={15} label={piano ? "Mute piano" : "Mute recording"}
          pressed={!volume} onClick={toggleMute} />
        <LevelSlider label={piano ? "Piano level" : "Recording level"} value={volume} onChange={setVolume} />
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

  const marks = timelineMarks(props);
  const showRibbon = showChords && chords.length > 0;
  const end = start + seconds;
  const time = Math.min(end, Math.max(position, start));
  return (
    <section ref={tracks} tabIndex={props.followPlayhead ? 0 : undefined}
      aria-describedby={props.followPlayhead ? shortcuts : undefined}
      onKeyDown={event => {
        if (!props.followPlayhead || event.target !== event.currentTarget || event.altKey || event.metaKey || event.ctrlKey) return;
        const anchor = position >= start && position < end ? (position - start) / seconds : 0.5;
        switch (event.key) {
          case "ArrowLeft": props.scrollByTime?.(-seconds / 4); break;
          case "ArrowRight": props.scrollByTime?.(seconds / 4); break;
          case "+":
          case "=": props.zoomBy?.(-400 * Math.LN2, anchor); break;
          case "-": props.zoomBy?.(400 * Math.LN2, anchor); break;
          case "Home": props.followPlayhead(); break;
          default: return;
        }
        event.preventDefault();
        const state = gesture.current;
        cancelAnimationFrame(state.frame);
        state.frame = state.remaining = 0;
      }}
      onWheel={event => {
        if (!props.scrollByTime || event.ctrlKey || event.metaKey) return;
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
      }} className={styles.timeline} data-study={study} data-chords={showRibbon} aria-label={props.label ?? "Timeline"}>
      {props.followPlayhead && <span id={shortcuts} hidden>Left and right pan. Plus and minus zoom. Home follows the playhead.</span>}
      {showRibbon && <>
        <div className={styles.heading}>{study ? <Icon name="music" size={15}/> : "Chords"}</div>
        <ChordRibbon {...props}/>
      </>}
      <div className={styles.heading}>{study ? null : "Tracks"}</div>
      <div className={styles.ruler} role="group" aria-label="Time ruler">
        {marks.map(({ index, at, left, label }, i) => (
          <button type="button" key={index} style={{ left: left + "%", width: ((marks[i + 1]?.left ?? 100) - left) + "%" }} data-even={index % 2 === 0}
            aria-label={"Seek to " + timeLabel(at, true)} onClick={() => seek(at)}>{label}</button>
        ))}
      </div>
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
        {marks.map(mark => (
          <div key={mark.index} aria-hidden="true" className={styles.beat} style={{ left: mark.left + "%" }}/>
        ))}
        <input className={styles.seek} type="range" aria-label="Seek in timeline" min={start} max={end}
          value={time} step={.001} aria-valuetext={timeLabel(time, true)}
          onChange={event => seek(event.currentTarget.valueAsNumber)}/>
        {position >= start && position <= end && (
          <div className={styles.playhead} aria-hidden="true" style={{ left: (position - start) / seconds * 100 + "%" }}/>
        )}
      </div>
    </section>
  );
}
