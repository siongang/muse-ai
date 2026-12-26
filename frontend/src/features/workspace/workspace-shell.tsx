"use client";

import { useMemo, type ReactNode } from "react";
import { studyHarmony, studyTiming, type Measure } from "@/session/study-context";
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
import { PianoTimeline } from "../timeline";
import { PerformanceVideo } from "../video/performance-video";
import { Inspector } from "../inspector/inspector";
import styles from "./workspace.module.css";

type WorkspaceShellProps = {
  song: Song;
  measures?: readonly Measure[];
  player: WorkspacePlayer;
  view: WorkspaceView;
  switchView: (view: WorkspaceView) => void;
  onImport?: () => void;
  feedback?: ReactNode;
  video?: File;
  attachVideo?: (file: File | null) => void;
  onTranscribe?: () => void;
  studyReady?: boolean;
};

// The app mounts one surface. A design comparison can render two from the
// same model without duplicating the player, analysis or panel preferences.
export function useWorkspaceModel({ song, player, view: requestedView }: Pick<WorkspaceShellProps, "song" | "player" | "view">) {
  // A saved Study link can resolve to an original, a pending job or an empty result.
  const hasNotes = song.notes.length > 0;
  const view = hasNotes ? requestedView : "practice";
  const session = useSongSession(song, player, view);
  const layout = useWorkspaceLayout(view);
  const { toggleMute } = useLevel(player.volume, player.setVolume);
  return { session, layout, toggleMute, view, hasNotes };
}

export function WorkspaceShell(props: WorkspaceShellProps) {
  const model = useWorkspaceModel(props);
  return <WorkspaceSurface {...props} model={model}/>;
}

export function WorkspaceSurface({
  song, measures, player, switchView, onImport, feedback, video, attachVideo, onTranscribe, studyReady, model, region,
}: WorkspaceShellProps & { model: ReturnType<typeof useWorkspaceModel>; region?: string }) {
  const Root = region ? "section" : "main";
  const { position } = player;
  const { layout, session, toggleMute, view, hasNotes } = model;
  const { settings, update, resize, style, reset } = layout;
  const { seek, resetZoom, passage, timeline, chords, notes, pressed, held, selected, selectNote } = session;
  const { start, seconds } = passage;
  const study = view === "study";
  const waveform = player.source === "recording" && !study
    ? player.waveform ?? { state: "loading" as const } : undefined;
  const showKeys = settings.keys;
  const showChords = hasNotes && settings.chords;
  const harmony = useMemo(() => study && showChords ? studyHarmony(song, chords) : undefined, [study, showChords, song, chords]);
  const timing = useMemo(() => study ? studyTiming(song, measures) : undefined, [study, song, measures]);
  const showPassage = hasNotes && settings.staff === "passage";
  const showHarmony = !study && hasNotes && (settings.staff === "chord" || showChords);
  const showVideo = !study && settings.video && video;
  const showInspector = study && hasNotes && settings.inspector;

  const keyboard = showKeys && (
    <div className={styles.keyboard}>
      {(study || showHarmony) && <Divider panel="keyboard" edge="top" resize={resize}/>}
      <Keyboard onAudition={player.audition} pressed={pressed} held={held}/>
    </div>
  );

  return (
    <Root className={styles.workspace} data-muse-theme="studio" data-view={view} style={style} aria-label={region ?? "Song workspace"}>
      <WorkspaceHeader midiUrl={song.midiUrl} title={song.title} view={view} switchView={switchView} onImport={onImport} onTranscribe={onTranscribe}
        hasNotes={hasNotes} canStudy={hasNotes || !!studyReady} settings={settings} update={update} hasVideo={Boolean(video)} attachVideo={attachVideo}
        reset={() => { reset(); resetZoom(); }}/>
      <div className={styles.studio}>
        <WorkspaceTransport waveform={waveform} song={song} player={{ ...player, seek, toggleLoop: () => {
          if (!player.loop && player.phrase) {
            const range = player.phrase;
            const cue = position >= range.start && position < range.end ? position : range.start;
            if (cue < start || cue >= start + seconds) session.followPlayhead();
          }
          player.toggleLoop();
        } }} toggleMute={toggleMute} start={start} seconds={seconds}/>
        {feedback}
        <div className={styles.body}>
          <div className={styles.editor}>
            {!study && (
              <PracticeDock keyboard={keyboard} passage={showPassage} resize={resize}
                harmony={showHarmony && (
                  <ChordGuide label={region && region + " · Practice guide"} chords={chords} position={position} seek={seek} showChords={showChords}
                    showStaff={settings.staff === "chord"}
                    divider={<Divider panel="harmony" edge="right" resize={resize}/>}/>
                )}
                video={showVideo && <PerformanceVideo file={showVideo} position={position} playing={player.playing}/>}
              />
            )}
            {showPassage && <div className={styles.staff}>
              <PassageStaff notes={notes} position={position} start={start} seconds={seconds} seek={seek} selectNote={session.goToNote}/>
              <Divider panel="staff" edge="bottom" resize={resize}/>
            </div>}
            <PianoTimeline bpm={song.bpm} tempoMap={song.tempoMap} zoomReset={session.zoomReset} followPlayhead={session.followPlayhead} scrollByTime={session.scrollByTime} zoomBy={session.zoomBy} label={region && region + " · Timeline"} visible={notes} bounds={timeline.bounds} waveform={waveform} source={player.source}
              fitSong={session.fitSong} duration={song.duration}
              loopControl={player.phrase && player.setPhrase ? {
                range: player.phrase, active: player.loop, duration: song.duration, change: player.setPhrase,
              } : undefined}
              chords={chords} harmony={harmony} timing={timing} study={study} position={position} start={start}
              seconds={seconds} seek={seek} seekInView={session.seekInView} selectNote={selectNote} selected={selected} showChords={showChords}
              names={settings.names} pedal={settings.pedal} toggleMute={toggleMute} volume={player.volume} setVolume={player.setVolume}
              divider={<Divider panel="rail" edge="right" resize={resize}/>}/>
            {study && keyboard}
          </div>
          {showInspector && <Inspector label={region && region + " · Inspector"} notes={timeline.notes} lastIndex={timeline.lastIndexAt(position)}
            selected={selected} harmony={harmony} chords={showChords ? chords : undefined} position={position} seek={seek}
            selectNote={session.goToNote} divider={<Divider panel="inspector" edge="left" resize={resize}/>}
            close={() => update({ inspector: false })}/>}
        </div>
      </div>
    </Root>
  );
}
