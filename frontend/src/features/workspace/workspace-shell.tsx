"use client";

import { useMemo, useState, type ReactNode } from "react";
import { analyzeChords } from "../study/harmony";
import { prepareNotes } from "../study/note-index";
import type { Song, Note } from "../study/song";
import { WorkspaceHeader } from "./workspace-header";
import { WorkspaceTransport, type WorkspacePlayer } from "./transport";
import { useWorkspaceLayout, type WorkspaceView } from "./layout";
import { Divider } from "./divider";
import { Keyboard, ChordGuide, PassageStaff } from "./guide";
import { PianoTimeline } from "./timeline";
import { TimelineTools } from "./timeline-tools";
import { PerformanceVideo } from "./performance-video";
import { Inspector } from "./inspector";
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

function keysAt(notes: Note[], position: number) {
  const pressed = new Set<number>();
  const held = new Set<number>();
  for (const note of notes) {
    if (note.start > position || note.soundEnd <= position) continue;
    if (note.end > position) pressed.add(note.pitch);
    else held.add(note.pitch);
  }
  return { pressed: [...pressed], held: [...held].filter(pitch => !pressed.has(pitch)) };
}

export function WorkspaceShell({ song, player, view, switchView, onImport, feedback, video, attachVideo, preview }: WorkspaceShellProps) {
  const { position, seek, pause } = player;
  const { settings, update, resize, style, reset } = useWorkspaceLayout(view);
  const [zoomChoice, setZoom] = useState<number>();
  const [selection, setSelection] = useState<Note>();
  const zoom = zoomChoice ?? (song.notes.length / song.duration > 9 ? 4 : 8);
  const seconds = Math.min(song.duration, zoom);
  const start = Math.min(Math.floor(position / zoom) * zoom, song.duration - seconds);
  const timeline = useMemo(() => prepareNotes(song), [song]);
  const chords = useMemo(() => analyzeChords(song), [song]);
  const notes = useMemo(() => timeline.between(start, start + seconds), [timeline, start, seconds]);
  const { pressed, held } = keysAt(notes, position);
  const selected = !player.playing && selection?.start === position ? selection : undefined;
  const study = view === "study";
  const hasNotes = song.notes.length > 0;
  const showKeys = hasNotes && settings.keys;
  const showChords = hasNotes && settings.chords;
  const showPassage = hasNotes && settings.staff === "passage";
  const showHarmony = !study && hasNotes && (settings.staff === "chord" || showChords);
  const showGuide = !study && (showKeys || showHarmony);
  const showVideo = !study && settings.video && video;
  const showInspector = study && hasNotes && settings.inspector;

  function selectNote(note: Note) {
    pause();
    setSelection(note);
    seek(note.start);
  }

  const keyboard = showKeys && (
    <div className={styles.keyboard}>
      {(study || showHarmony) && <Divider panel="keyboard" edge="top" resize={resize}/>}
      <Keyboard pressed={pressed} held={held}/>
    </div>
  );

  return (
    <main className={styles.workspace} data-view={view} style={style} aria-label="Song workspace">
      <WorkspaceHeader title={song.title} view={view} switchView={switchView} onImport={onImport}
        hasNotes={hasNotes} settings={settings} update={update} hasVideo={Boolean(video)} attachVideo={attachVideo}
        reset={() => { reset(); setZoom(undefined); }}/>
      <div className={styles.studio}>
        <WorkspaceTransport song={song} player={player} start={start} seconds={seconds}/>
        {feedback}
        <div className={styles.body}>
          <div className={styles.editor}>
            {(showGuide || showVideo) && (
              <div className={styles.dock} data-split={Boolean(showGuide && showVideo)}
                data-harmony={showHarmony} data-keys={showKeys} data-passage={showPassage}>
                {showGuide && <div className={styles.guide}>
                  {showHarmony && (
                    <div className={styles.harmony}>
                      <ChordGuide chords={chords} position={position} seek={seek} showChords={showChords}
                        showStaff={settings.staff === "chord"}
                        divider={<Divider panel="harmony" edge="right" resize={resize}/>}/>
                    </div>
                  )}
                  {keyboard}
                </div>}
                {showVideo && <div className={styles.video}>
                  <PerformanceVideo file={showVideo} position={position} playing={player.playing}/>
                  {showGuide && <Divider panel="video" edge="left" resize={resize}/>}
                </div>}
                <Divider panel="dock" edge="bottom" resize={resize}/>
              </div>
            )}
            <TimelineTools hasNotes={hasNotes} study={study} passage={showPassage} pressed={pressed} held={held}
              setPassage={open => update({ staff: open ? "passage" : "off" })}
              zoom={zoom} setZoom={setZoom} start={start} duration={song.duration} seek={seek}/>
            {showPassage && <div className={styles.staff}>
              <PassageStaff notes={notes} position={position} start={start} seconds={seconds} seek={seek} selectNote={selectNote}/>
              <Divider panel="staff" edge="bottom" resize={resize}/>
            </div>}
            <PianoTimeline song={song} prepared={timeline} source={player.source} chords={chords} study={study} position={position} start={start}
              seconds={seconds} seek={seek} selectNote={selectNote} selected={selected} showChords={showChords}
              names={settings.names} pedal={settings.pedal} volume={player.volume} setVolume={player.setVolume}
              divider={<Divider panel="rail" edge="right" resize={resize}/>}/>
            {study && keyboard}
          </div>
          {showInspector && <Inspector notes={timeline.notes} lastIndex={timeline.lastIndexAt(position)}
            selected={selected} chords={showChords ? chords : undefined} position={position} seek={seek}
            selectNote={selectNote} resize={resize} close={() => update({ inspector: false })}/>}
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
