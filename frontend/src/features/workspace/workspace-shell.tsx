"use client";

import type { ReactNode } from "react";
import { useLevel } from "@/design-system/primitives";
import { useSongSession } from "@/session/use-song-session";
import type { WorkspacePlayer } from "@/session/player";
import type { Song } from "@/session/song";
import { PracticeDock } from "./practice-dock";
import { WorkspaceHeader } from "./workspace-header";
import { WorkspaceTransport } from "../transport";
import { useWorkspaceLayout, type WorkspaceView } from "./layout";
import { Divider } from "./divider";
import { Keyboard } from "../piano/keyboard";
import { ChordGuide } from "../harmony/chord-guide";
import { PassageStaff } from "../notation/staff";
import { PianoTimeline, TimelineTools } from "../timeline";
import { PerformanceVideo } from "../video/performance-video";
import { Inspector } from "../inspector/inspector";
import styles from "./workspace.module.css";

type WorkspaceShellProps = {
  song: Song;
  player: WorkspacePlayer;
  view: WorkspaceView;
  switchView: (view: WorkspaceView) => void;
  onImport?: () => void;
  feedback?: ReactNode;
  video?: File;
  attachVideo?: (file: File | null) => void;
  preview?: boolean;
};

export function WorkspaceShell({ song, player, view, switchView, onImport, feedback, video, attachVideo, preview }: WorkspaceShellProps) {
  const { position, seek } = player;
  const { settings, update, resize, style, reset } = useWorkspaceLayout(view);
  const { toggleMute } = useLevel(player.volume, player.setVolume);
  const { zoom, setZoom, resetZoom, passage, timeline, chords, notes, pressed, held, selected, selectNote } =
    useSongSession(song, player);
  const { start, seconds } = passage;
  const study = view === "study";
  const hasNotes = song.notes.length > 0;
  const showKeys = hasNotes && settings.keys;
  const showChords = hasNotes && settings.chords;
  const showPassage = hasNotes && settings.staff === "passage";
  const showHarmony = !study && hasNotes && (settings.staff === "chord" || showChords);
  const showVideo = !study && settings.video && video;
  const showInspector = study && hasNotes && settings.inspector;

  const keyboard = showKeys && (
    <div className={styles.keyboard}>
      {(study || showHarmony) && <Divider panel="keyboard" edge="top" resize={resize}/>}
      <Keyboard pressed={pressed} held={held}/>
    </div>
  );

  return (
    <main className={styles.workspace} data-muse-theme="studio" data-view={view} style={style} aria-label="Song workspace">
      <WorkspaceHeader title={song.title} view={view} switchView={switchView} onImport={onImport}
        hasNotes={hasNotes} settings={settings} update={update} hasVideo={Boolean(video)} attachVideo={attachVideo}
        reset={() => { reset(); resetZoom(); }}/>
      <div className={styles.studio}>
        <WorkspaceTransport song={song} player={player} toggleMute={toggleMute} start={start} seconds={seconds}/>
        {feedback}
        <div className={styles.body}>
          <div className={styles.editor}>
            {!study && (
              <PracticeDock keyboard={keyboard} passage={showPassage} resize={resize}
                harmony={showHarmony && (
                  <ChordGuide chords={chords} position={position} seek={seek} showChords={showChords}
                    showStaff={settings.staff === "chord"}
                    divider={<Divider panel="harmony" edge="right" resize={resize}/>}/>
                )}
                video={showVideo && <PerformanceVideo file={showVideo} position={position} playing={player.playing}/>}
              />
            )}
            <TimelineTools hasNotes={hasNotes} study={study} showStaff={showPassage} pressed={pressed} held={held}
              setStaff={open => update({ staff: open ? "passage" : "off" })}
              zoom={zoom} setZoom={setZoom} passage={passage} duration={song.duration} seek={seek}/>
            {showPassage && <div className={styles.staff}>
              <PassageStaff notes={notes} position={position} start={start} seconds={seconds} seek={seek} selectNote={selectNote}/>
              <Divider panel="staff" edge="bottom" resize={resize}/>
            </div>}
            <PianoTimeline visible={notes} bounds={timeline.bounds} hasNotes={hasNotes} source={player.source}
              chords={chords} study={study} position={position} start={start}
              seconds={seconds} seek={seek} selectNote={selectNote} selected={selected} showChords={showChords}
              names={settings.names} pedal={settings.pedal} toggleMute={toggleMute} volume={player.volume} setVolume={player.setVolume}
              divider={<Divider panel="rail" edge="right" resize={resize}/>}/>
            {study && keyboard}
          </div>
          {showInspector && <Inspector notes={timeline.notes} lastIndex={timeline.lastIndexAt(position)}
            selected={selected} chords={showChords ? chords : undefined} position={position} seek={seek}
            selectNote={selectNote} divider={<Divider panel="inspector" edge="left" resize={resize}/>}
            close={() => update({ inspector: false })}/>}
        </div>
      </div>
      <footer className={styles.status}>
        <span>{song.kind === "audio" ? "Recording" : song.kind === "example" ? "Example MIDI" : "MIDI"}
          {hasNotes && " · " + song.notes.length.toLocaleString("en-US") + " notes"}
          {song.bpm && " · " + Math.round(song.bpm * 10) / 10 + " BPM"}
        </span>
        <span>{preview ? "Silent preview" : showVideo ? "Local video · Muted" : <><kbd>Space</kbd> Play / pause</>}</span>
      </footer>
    </main>
  );
}
