import type { Note, Song } from "./song";

export const zoomLevels = [1, 2, 4, 8, 16] as const;
export type Zoom = (typeof zoomLevels)[number];

export function defaultZoom(song: Song): Zoom {
  return song.notes.length / song.duration > 9 ? 4 : 8;
}

// Anchor the final window at the end of the song, even for a partial page.
// Seeking to the previous/next window must still land on a page boundary.
export function passageAt(duration: number, position: number, zoom: Zoom) {
  const seconds = Math.min(duration, zoom);
  const start = Math.min(Math.floor(Math.max(0, position) / zoom) * zoom, duration - seconds);
  const previous = start > 0 ? (Math.ceil(start / zoom) - 1) * zoom : undefined;
  const next = start < duration - seconds ? start + zoom : undefined;
  return { start, seconds, previous, next };
}

export function keysAt(notes: readonly Note[], position: number) {
  const pressed = new Set<number>();
  const held = new Set<number>();
  for (const note of notes) {
    if (note.start > position || note.soundEnd <= position) continue;
    if (note.end > position) pressed.add(note.pitch);
    else held.add(note.pitch);
  }
  return { pressed: [...pressed], held: [...held].filter(pitch => !pressed.has(pitch)) };
}
