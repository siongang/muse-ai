import type { Song } from "@/session/song";

// Only the opaque token travels through the router. Keep at most one MIDI file in memory.
let current: { token: string; song: Song } | undefined;

export function localMidiHref(song: Song) {
  const token = crypto.randomUUID();
  current = { token, song };
  return `/workspace?localMidi=${token}`;
}

export function localMidiSong(token: string) {
  return current?.token === token ? current.song : undefined;
}
