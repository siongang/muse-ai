"use client";

import { useMemo, useReducer, useState } from "react";
import { analyzeChords } from "./harmony";
import { prepareNotes } from "./note-index";
import { defaultZoom, keysAt } from "./passage";
import { activateView, initialViewports, panViewport, visiblePassage, zoomViewport, type SongView } from "./viewports";
import type { WorkspacePlayer } from "./player";
import type { Note, Song } from "./song";

// Mounted once per song. A view switch neither owns nor resets this state.
export function useSongSession(song: Song, player: WorkspacePlayer, view: SongView = "practice") {
  const [views, setViews] = useState(() => initialViewports(defaultZoom(song), view, player.playing));
  const [zoomReset, cancelZoom] = useReducer((n: number) => n + 1, 0);
  const [selection, setSelection] = useState<Note>();
  const { position } = player;
  const timeline = useMemo(() => prepareNotes(song), [song]);
  const chords = useMemo(() => analyzeChords(song), [song]);
  const active = activateView(views, view, player.playing, song.duration, position);
  if (active !== views) {
    setViews(active);
    cancelZoom();
  }
  const viewport = active[view];
  const following = viewport.pan === undefined;
  const passage = visiblePassage(viewport, song.duration, position);

  function updateViewport(change: (current: typeof viewport) => typeof viewport) {
    setViews(previous => {
      const next = change(previous[view]);
      return next === previous[view] ? previous : { ...previous, [view]: next };
    });
  }

  function scrollByTime(delta: number) {
    cancelZoom();
    updateViewport(current => panViewport(current, song.duration, position, delta));
  }

  function zoomBy(delta: number, anchor: number) {
    updateViewport(current => zoomViewport(current, song.duration, position, delta, anchor));
  }

  function followPlayhead() {
    cancelZoom();
    updateViewport(current => current.pan === undefined ? current : { zoom: current.zoom });
  }

  function seekInView(time: number) {
    setSelection(undefined);
    player.seek(time);
  }

  function seek(time: number) {
    followPlayhead();
    seekInView(time);
  }

  const { start, seconds } = passage;
  const notes = useMemo(() => timeline.between(start, start + seconds), [timeline, start, seconds]);
  function goToNote(note: Note) {
    player.pause();
    seek(note.start);
    setSelection(note);
  }

  return {
    passage, zoomBy, zoomReset, seek, followPlayhead, following,
    fitSong: () => {
      cancelZoom();
      updateViewport(() => ({ zoom: song.duration }));
    },
    resetZoom: () => {
      cancelZoom();
      updateViewport(() => ({ zoom: defaultZoom(song) }));
    },
    timeline, chords, notes, selected: selection, selectNote: setSelection, goToNote, seekInView, scrollByTime, ...keysAt(following ? notes : timeline.between(position, position + 0.000001), position),
  };
}
