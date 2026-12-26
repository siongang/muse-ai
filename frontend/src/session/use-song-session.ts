"use client";

import { useMemo, useState } from "react";
import { analyzeChords } from "./harmony";
import { prepareNotes } from "./note-index";
import { defaultZoom, zoomLevels, keysAt, passageAt, type Zoom } from "./passage";
import type { WorkspacePlayer } from "./player";
import type { Note, Song } from "./song";

// Mounted once per song. A view switch neither owns nor resets this state.
export function useSongSession(song: Song, player: WorkspacePlayer) {
  const [zoom, setZoom] = useState<Zoom>(() => defaultZoom(song));
  const [selection, setSelection] = useState<Note>();
  const { position } = player;
  const timeline = useMemo(() => prepareNotes(song), [song]);
  const chords = useMemo(() => analyzeChords(song), [song]);
  const [pan, setPan] = useState<number>();
  const [wasPlaying, setWasPlaying] = useState(player.playing);
  if (wasPlaying !== player.playing) {
    setWasPlaying(player.playing);
    if (player.playing) setPan(undefined);
  }
  const page = passageAt(song.duration, position, zoom);
  const passage = { ...page, start: pan ?? page.start };

  function scrollByTime(delta: number) {
    const limit = song.duration - page.seconds;
    setPan(current => Math.max(0, Math.min(limit, (current ?? page.start) + delta)));
  }

  function zoomBy(delta: number, anchor: number) {
    const next = Math.max(zoomLevels[0], Math.min(song.duration, zoomLevels[zoomLevels.length - 1],
      passage.seconds * Math.exp(delta / 400)));
    if (next === passage.seconds || song.duration <= zoomLevels[0]) return;
    const start = passage.start + (passage.seconds - next) * anchor;
    setPan(Math.max(0, Math.min(song.duration - next, start)));
    setZoom(next);
  }

  function seek(time: number) {
    setPan(undefined);
    player.seek(time);
  }

  const { start, seconds } = passage;
  const notes = useMemo(() => timeline.between(start, start + seconds), [timeline, start, seconds]);
  const selected = !player.playing && selection?.start === position ? selection : undefined;

  function selectNote(note: Note) {
    player.pause();
    setSelection(note);
    seek(note.start);
  }

  return {
    passage, zoomBy, seek, resetZoom: () => { setPan(undefined); setZoom(defaultZoom(song)); },
    timeline, chords, notes, selected, selectNote, scrollByTime, ...keysAt(pan !== undefined ? timeline.between(position, position + 0.000001) : notes, position),
  };
}
