"use client";

import { useMemo, type ReactNode } from "react";
import type { Chord } from "@/session/harmony";
import type { PlaybackSource } from "@/session/player";
import { timeLabel } from "@/session/format";
import type { Waveform } from "@/session/waveform";
import { WaveformClip } from "./waveform-clip";
import { NoteLane, type NoteLaneProps } from "./note-lane";
import { Icon } from "@/design-system/icons";
import { IconButton, LevelSlider } from "@/design-system/primitives";
import styles from "./piano-timeline.module.css";

export type PianoTimelineProps = NoteLaneProps & {
  label?: string;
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
  const showRibbon = showChords && chords.length > 0;
  const end = start + seconds;
  const time = Math.min(end, Math.max(position, start));
  return (
    <section className={styles.timeline} data-study={study} data-chords={showRibbon} aria-label={props.label ?? "Timeline"}>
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
        {!waveform ? <NoteLane {...props}/> : waveform.state === "ready" ? (
          <div className={styles.grid}>
            <WaveformClip waveform={waveform} start={start} seconds={seconds} label="Recording waveform"/>
          </div>
        ) : (
          <div className={styles.empty} role="status">
            {waveform.state === "loading" ? "Loading waveform…" : "Waveform unavailable"}
          </div>
        )}
        <input className={styles.seek} type="range" aria-label="Seek in timeline" min={start} max={end}
          value={time} step={.001} aria-valuetext={timeLabel(time, true)}
          onChange={event => seek(event.currentTarget.valueAsNumber)}/>
        <div className={styles.playhead} aria-hidden="true" style={{ left: (time - start) / seconds * 100 + "%" }}/>
      </div>
    </section>
  );
}
