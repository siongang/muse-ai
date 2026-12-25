"use client";

import { useMemo, useRef } from "react";
import type { Song } from "../../study/song";
import { timeLabel } from "../../study/study-format";
import { Icon } from "../../study/study-icons";
import type { usePlayer } from "../../study/use-player";
import styles from "./transport.module.css";

export type WorkspacePlayer = Pick<ReturnType<typeof usePlayer>,
  | "position" | "playing" | "starting" | "toggle" | "pause" | "seek"
  | "volume" | "setVolume" | "loop" | "toggleLoop" | "pianoSound"
  | "soundLoading" | "setPianoSound" | "source" | "setSource"
>;

type TransportProps = {
  song: Song;
  player: WorkspacePlayer;
  start: number;
  seconds: number;
};

// Keep normal piano pitches on the 88-key scale, expanding for outlying MIDI notes.
function noteOverview({ notes, duration }: Song) {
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

function SongOverview({ song, player, start, seconds }: TransportProps) {
  const notes = useMemo(() => song.notes.length > 0 ? noteOverview(song) : null, [song]);
  const fraction = (time: number) => Math.max(0, Math.min(time / song.duration, 1));
  const position = fraction(player.position) * 100 + "%";
  return (
    <div className={styles.overview}>
      {notes ?? <div className={styles.progress} aria-hidden="true"><div style={{ width: position }} /></div>}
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
  const lastVolume = useRef(0.75);
  const playLabel = player.starting ? "Cancel playback" : player.playing ? "Pause" : "Play";
  const canCompare = song.kind === "audio" && song.notes.length > 0;

  function toggleMute() {
    if (player.volume > 0) {
      lastVolume.current = player.volume;
      player.setVolume(0);
    } else player.setVolume(lastVolume.current);
  }

  return (
    <div className={styles.transport}>
      <div className={styles.toolbar}>
        <div className={styles.left}>
          <div className={styles.controls} role="group" aria-label="Playback">
            <button type="button" aria-label="Return to start" title="Return to start" onClick={() => player.seek(0)}>
              <Icon name="start" size={23} />
            </button>
            <button type="button" aria-label={playLabel} title={playLabel} onClick={player.toggle}>
              <Icon name={player.playing || player.starting ? "pause" : "play"} size={26} />
            </button>
            <button type="button" aria-label="Loop" title="Loop" aria-pressed={player.loop} onClick={player.toggleLoop}>
              <Icon name="loop" size={20} />
            </button>
          </div>
          {canCompare && (
            <div className={styles.source} role="group" aria-label="Playback source">
              <button type="button" aria-pressed={player.source === "recording"} onClick={() => player.setSource("recording")}>Original</button>
              <button type="button" aria-pressed={player.source === "midi"} onClick={() => player.setSource("midi")}>MIDI</button>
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
          <button type="button" aria-label={player.volume ? "Mute" : "Unmute"}
            title={player.volume ? "Mute" : "Unmute"} onClick={toggleMute}>
            <Icon name={player.volume ? "volume" : "mute"} />
          </button>
          <input type="range" aria-label="Volume" min="0" max="1" step="0.01" value={player.volume}
            aria-valuetext={Math.round(player.volume * 100) + " percent"}
            onChange={event => player.setVolume(event.currentTarget.valueAsNumber)} />
        </div>
      </div>
      <SongOverview {...props} />
    </div>
  );
}
