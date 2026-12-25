import { prepareTransportSession, type PreparedSource } from '../audio-engine/adapters/prepared-sources';
import type { PreparedTransportSession } from '../audio-engine/core';
import { pianoClipDuration, type PianoBank } from './piano-sound';
import type { Song } from '@/session/song';

const VELOCITY_GAINS = [.13, .23, .35, .5, .66, .83, 1];
const BRIGHT_VELOCITY_LAYER = 4;
const SOURCE_MIX = { mute: false, solo: false, pan: 0 };

export async function prepareStudySource(
  song: Song,
  context: BaseAudioContext,
  piano: PianoBank,
  signal: AbortSignal,
  loadRecording = () => decodeRecording(song, context, signal),
): Promise<PreparedTransportSession> {
  if (!Number.isFinite(song.duration) || song.duration <= 0) throw new Error('This file has no playable duration.');
  const sources: PreparedSource[] = [];
  if (song.audio || song.audioUrl) {
    const buffer = await loadRecording();
    sources.push({
      ...SOURCE_MIX, id: 'recording', name: song.title, kind: 'recording', gain: 1,
      clips: [{ id: 'original', buffer, start: 0, in: 0, duration: Math.min(song.duration, buffer.duration) }],
    });
  } else if (song.kind === 'audio') {
    throw new Error('The original audio is unavailable.');
  }
  if (song.notes.length) {
    const noteLayers: Song['notes'][] = VELOCITY_GAINS.map(() => []);
    const longestHolds = [new Map<number, number>(), new Map<number, number>()];
    for (const note of song.notes) {
      if (!Number.isInteger(note.pitch) || note.pitch < 0 || note.pitch > 127 ||
          ![note.start, note.soundEnd, note.velocity].every(Number.isFinite) ||
          note.start < 0 || note.start >= song.duration || note.soundEnd <= note.start || note.velocity <= 0) continue;
      const layer = Math.min(VELOCITY_GAINS.length - 1, Math.floor(note.velocity / 19));
      noteLayers[layer].push(note);
      const holds = longestHolds[Number(layer >= BRIGHT_VELOCITY_LAYER)];
      const held = Math.min(note.soundEnd, song.duration) - note.start;
      holds.set(note.pitch, Math.max(holds.get(note.pitch) ?? 0, held));
    }
    let sliceStart = performance.now();
    for (const [layer, notes] of noteLayers.entries()) {
      const clips: PreparedSource['clips'][number][] = [];
      const bright = layer >= BRIGHT_VELOCITY_LAYER;
      const holds = longestHolds[Number(bright)];
      for (const note of notes) {
        const buffer = piano.get(note.pitch, bright, holds.get(note.pitch));
        const duration = pianoClipDuration(buffer, note.soundEnd - note.start, song.duration - note.start);
        clips.push({ id: note.id, buffer, start: note.start, in: 0, duration });
        if (performance.now() - sliceStart >= 9) {
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          signal.throwIfAborted();
          sliceStart = performance.now();
        }
      }
      if (clips.length) sources.push({
        ...SOURCE_MIX, id: `piano-${layer}`, name: song.title, kind: 'midi',
        gain: VELOCITY_GAINS[layer], clips,
      });
    }
  }

  if (!sources.length) throw new Error('This file has no playable notes.');

  // The transport derives its extent from clips. Preserve the source's trailing silence
  // even when its last piano note decays before the file ends.
  const silence = context.createBuffer(1, 1, context.sampleRate);
  const duration = Math.min(silence.duration, song.duration);
  sources.push({
    ...SOURCE_MIX, id: 'extent', kind: 'audio', gain: 0,
    clips: [{ id: 'end', buffer: silence, start: song.duration - duration, in: 0, duration }],
  });
  return prepareTransportSession(sources);
}

export async function decodeRecording(song: Song, context: BaseAudioContext, signal: AbortSignal): Promise<AudioBuffer> {
  if (song.audio) {
    try {
      const original = await context.decodeAudioData(song.audio.slice(0));
      signal.throwIfAborted();
      return original;
    } catch {
      signal.throwIfAborted();
      if (!song.audioUrl) throw new Error('This browser couldn’t decode the original audio.');
    }
  }
  try {
    const response = await fetch(song.audioUrl!, { signal });
    if (!response.ok) throw new Error('Recording download failed');
    const bytes = await response.arrayBuffer();
    signal.throwIfAborted();
    const canonical = await context.decodeAudioData(bytes);
    signal.throwIfAborted();
    return canonical;
  } catch {
    signal.throwIfAborted();
    throw new Error('Couldn’t load the playable recording.');
  }
}
