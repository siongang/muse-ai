"use client";

import { useMemo } from "react";
import { IconButton, LevelSlider, ToggleButton } from "@/design-system/primitives";
import type { Song } from "@/session/song";
import { timeLabel } from "@/session/format";
import type { WorkspacePlayer } from "@/session/player";
import { WaveformClip } from "../timeline/waveform-clip";
import type { Waveform } from "@/session/waveform";
import styles from "./transport.module.css";

type TransportProps = {
  song: Pick<Song, "notes" | "kind" | "duration">;
  player: WorkspacePlayer;
  waveform?: Waveform;
  toggleMute: () => void;
  start: number;
  seconds: number;
};

// Keep normal piano pitches on the 88-key scale, expanding for outlying MIDI notes.
function noteOverview({ notes, duration }: TransportProps["song"]) {
  let low = 21;
  let high = 108;
  for (const { pitch } of notes) {
    low = Math.min(low, pitch);
    high = Math.max(high, pitch);
  }
  const scale = 1600 / duration;
  const path = notes.map(({ start, end, pitch }) =>
    `M${(start * scale).toFixed(2)} ${high - pitch + 2}h${Math.max(1, (end - start) * scale).toFixed(2)}`
  ).join("");
  return (
    <svg viewBox={`0 0 1600 ${high - low + 4}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={path} stroke="currentColor" strokeWidth="3" />
    </svg>
  );
}

function SongOverview({ song, player, start, seconds, waveform }: TransportProps) {
  const notes = useMemo(() => !waveform && song.notes.length > 0 ? noteOverview(song) : null, [song, waveform]);
  const fraction = (time: number) => Math.max(0, Math.min(time / song.duration, 1));
  const position = fraction(player.position) * 100 + "%";
  return (
    <div className={styles.overview}>
      {waveform?.state === "ready"
        ? <WaveformClip waveform={waveform} start={0} seconds={song.duration} label="Full recording waveform"/>
        : notes ?? <div className={styles.progress} aria-hidden="true"><div style={{ width: position }} /></div>}
      {seconds > 0 && (
        <span style={{ left: fraction(start) * 100 + "%", right: (1 - fraction(start + seconds)) * 100 + "%" }} />
      )}
      <i style={{ left: position }} />
      <input type="range" min="0" max={song.duration} step="0.01" value={player.position}
        aria-label="Seek through song" aria-valuetext={timeLabel(player.position, true)}
        onChange={event => player.seek(event.currentTarget.valueAsNumber)} />
    </div>
  );
}

export function WorkspaceTransport(props: TransportProps) {
  const { song, player } = props;
  const playLabel = player.starting ? "Cancel playback" : player.playing ? "Pause" : "Play";
  const canCompare = song.kind === "audio" && song.notes.length > 0;

  return (
    <div className={styles.transport}>
      <div className={styles.toolbar}>
        <div className={styles.left}>
          <div className={styles.controls} role="group" aria-label="Playback">
            <IconButton icon="start" size={23} label="Return to start" onClick={() => player.seek(0)} />
            <IconButton icon={player.playing || player.starting ? "pause" : "play"} size={26}
              label={playLabel} onClick={player.toggle} />
            <IconButton icon="loop" size={20} label="Loop" pressed={player.loop} onClick={player.toggleLoop} />
          </div>
          {canCompare && (
            <div className={styles.source} role="group" aria-label="Playback source">
              <ToggleButton pressed={player.source === "recording"} onPressedChange={() => player.setSource("recording")}>Original</ToggleButton>
              <ToggleButton pressed={player.source === "midi"} onPressedChange={() => player.setSource("midi")}>MIDI</ToggleButton>
            </div>
          )}
        </div>
        <div className={styles.display}>
          <div><strong>{timeLabel(player.position, true)}</strong><small>Position</small></div>
          <div><strong>{timeLabel(song.duration)}</strong><small>Total</small></div>
        </div>
        <div className={styles.sound}>
          {song.notes.length > 0 && (
            <>
              <select aria-label="MIDI piano sound" value={player.soundLoading ? "loading" : player.pianoSound}
                onChange={event => void player.setPianoSound(event.currentTarget.value === "acoustic" ? "acoustic" : "electric")}>
                <option value="electric">Electric piano</option>
                <option value="acoustic">Acoustic grand</option>
                {player.soundLoading && <option value="loading" disabled>Loading…</option>}
              </select>
              <span role="status" className="sr-only">{player.soundLoading ? "Loading piano sound…" : null}</span>
            </>
          )}
          <IconButton icon={player.volume ? "volume" : "mute"}
            label={player.volume ? "Mute" : "Unmute"} onClick={props.toggleMute} />
          <LevelSlider label="Volume" value={player.volume} onChange={player.setVolume} />
        </div>
      </div>
      <SongOverview {...props} />
    </div>
  );
}
