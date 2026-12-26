"use client";

import { useEffect, useState } from "react";
import { useDuetBars } from "../study/use-duet-bars";
import { useStudySong } from "../study/use-study-song";
import { usePlayer } from "../study/use-player";
import { ImportDialog } from "../study/import-dialog";
import { Icon } from "@/design-system/icons";
import type { WorkspaceView } from "./layout";
import { WorkspaceShell } from "./workspace-shell";
import styles from "./workspace.module.css";

export function SongWorkspace({ initialView, initialImport = false }: { initialView: WorkspaceView; initialImport?: boolean }) {
  const { song, openSong, readySong, notice, actOnNotice, dismissNotice } = useStudySong();
  const measures = useDuetBars(song);
  const player = usePlayer(song, { waveform: true, adjustableLoop: true });
  const { toggle } = player;
  const [view, setView] = useState(initialView);
  const [importing, setImporting] = useState(initialImport);
  const [video, setVideo] = useState<{ file: File; songId: string }>();

  function switchView(next: WorkspaceView) {
    if (next === "study" && readySong) openSong(readySong);
    setView(next);
    const url = new URL(window.location.href);
    if (next === "study") url.searchParams.set("view", next);
    else if (url.pathname === "/study") url.searchParams.set("view", "practice");
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (importing || event.isComposing || event.defaultPrevented || event.metaKey || event.ctrlKey ||
        event.altKey || event.code !== "Space") return;
      const target = event.target;
      if (target instanceof HTMLElement && target.isContentEditable) return;
      if (target instanceof Element && target.closest(
        'dialog, [role="dialog"], [role="textbox"], textarea, input:not([type=range], [type=radio], [type=checkbox], [type=button])'
      )) return;
      // Take Space before focused controls (including staff notes) can activate or scroll.
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) toggle();
    }
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [importing, toggle]);

  const transcribe = notice?.action === "Transcribe piano" ? actOnNotice : undefined;
  const feedback = (
    <>
      {(player.error || player.soundError) && <div className={styles.feedback}>
        <span role="alert">{player.error || player.soundError}</span>
      </div>}
      {notice && !transcribe && <div className={styles.feedback}>
        <span role={notice.failed ? "alert" : "status"}>{notice.message}</span>
        {notice.action && <button onClick={actOnNotice}>{notice.action}</button>}
        <button onClick={dismissNotice} aria-label="Dismiss recording notice"><Icon name="close"/></button>
      </div>}
    </>
  );

  return (
    <>
      <WorkspaceShell key={song.id} song={song} measures={measures} player={player} view={view} switchView={switchView}
        feedback={feedback} studyReady={!!readySong} onTranscribe={transcribe} video={video?.songId === song.id ? video.file : undefined}
        attachVideo={file => setVideo(file ? { file, songId: song.id } : undefined)}
        onImport={() => { player.pause(); setImporting(true); }}/>
      <div className={styles.import} data-muse-theme="studio">
        <ImportDialog open={importing} onClose={() => {
        setImporting(false);
        const url = new URL(window.location.href);
        if (url.searchParams.has("import")) {
          url.searchParams.delete("import");
          window.history.replaceState(window.history.state, "", url);
        }
      }}
          onSong={(next, failure) => { setVideo(undefined); openSong(next, failure); }}/>
      </div>
    </>
  );
}
