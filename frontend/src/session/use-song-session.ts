"use client";

import { useMemo, useState } from "react";
import { analyzeChords } from "./harmony";
import { prepareNotes } from "./note-index";
import { defaultZoom, keysAt, passageAt, type Zoom } from "./passage";
import type { WorkspacePlayer } from "./player";
import type { Note, Song } from "./song";

// Mounted once per song. A view switch neither owns nor resets this state.
export function useSongSession(song: Song, player: WorkspacePlayer) {
  const [zoom, setZoom] = useState<Zoom>(() => defaultZoom(song));
  const [selection, setSelection] = useState<Note>();
  const { position } = player;
  const timeline = useMemo(() => prepareNotes(song), [song]);
  const chords = useMemo(() => analyzeChords(song), [song]);
  const passage = passageAt(song.duration, position, zoom);
  const { start, seconds } = passage;
  const notes = useMemo(() => timeline.between(start, start + seconds), [timeline, start, seconds]);
  const selected = !player.playing && selection?.start === position ? selection : undefined;

  function selectNote(note: Note) {
    player.pause();
    setSelection(note);
    player.seek(note.start);
  }

  return {
    passage, zoom, setZoom, resetZoom: () => setZoom(defaultZoom(song)),
    timeline, chords, notes, selected, selectNote, ...keysAt(notes, position),
  };
}
