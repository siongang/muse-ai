"use client";

import { useEffect, useState } from "react";
import { useStudySong } from "../study/use-study-song";
import { usePlayer } from "../study/use-player";
import { ImportDialog } from "../study/import-dialog";
import { Icon } from "@/design-system/icons";
import type { WorkspaceView } from "./layout";
import { WorkspaceShell } from "./workspace-shell";
import styles from "./workspace.module.css";

export function SongWorkspace({ initialView, initialImport = false }: { initialView: WorkspaceView; initialImport?: boolean }) {
  const { song, openSong, notice, actOnNotice, dismissNotice } = useStudySong();
  const player = usePlayer(song, { waveform: true });
  const { toggle } = player;
  const [view, setView] = useState(initialView);
  const [importing, setImporting] = useState(initialImport);
  const [video, setVideo] = useState<{ file: File; songId: string }>();

  function switchView(next: WorkspaceView) {
    setView(next);
    const url = new URL(window.location.href);
    if (next === "study") url.searchParams.set("view", next);
    else if (url.pathname === "/study") url.searchParams.set("view", "practice");
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (importing || event.repeat || event.defaultPrevented || event.metaKey || event.ctrlKey ||
        event.altKey || event.code !== "Space") return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable ||
        target.closest("input,textarea,select,button,a,[role=button],[role=separator]"))) return;
      event.preventDefault();
      toggle();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [importing, toggle]);

  const feedback = (
    <>
      {(player.error || player.soundError) && <div className={styles.feedback}>
        <span role="alert">{player.error || player.soundError}</span>
      </div>}
      {notice && <div className={styles.feedback}>
        <span role={notice.failed ? "alert" : "status"}>{notice.message}</span>
        {notice.action && <button onClick={actOnNotice}>{notice.action}</button>}
        <button onClick={dismissNotice} aria-label="Dismiss recording notice"><Icon name="close"/></button>
      </div>}
    </>
  );

  return (
    <>
      <WorkspaceShell key={song.id} song={song} player={player} view={view} switchView={switchView}
        feedback={feedback} video={video?.songId === song.id ? video.file : undefined}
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
