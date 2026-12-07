import type { Clip, PreparedTransportSession, Track, TransportSourceKind } from '../core';

type SourceTrack = Omit<Track, 'clips' | 'kind'>;
type RenderedClip = Readonly<Omit<Clip, 'assetId' | 'playbackRate'> & { buffer: AudioBuffer }>;

export interface PreparedSource extends SourceTrack {
  readonly kind: TransportSourceKind;
  readonly clips: readonly RenderedClip[];
}

/** A validated note on the recording timeline. soundEnd includes the resolved pedal tail. */
export interface ResolvedTransportNote {
  readonly id: string;
  readonly pitch: number;
  readonly velocity: number;
  readonly start: number;
  readonly soundEnd: number;
}

/** Renders the note span before playback. A later instrument can supply a different renderer. */
export interface PreparedNoteRenderer {
  renderNote(note: ResolvedTransportNote): AudioBuffer;
}

export function prepareNoteSource(
  track: SourceTrack,
  notes: readonly ResolvedTransportNote[],
  renderer: PreparedNoteRenderer,
): PreparedSource {
  const clips = notes.map(note => {
    const duration = note.soundEnd - note.start;
    if (!Number.isFinite(note.start) || !Number.isFinite(duration) || note.start < 0 || duration <= 0) {
      throw new RangeError('Note span must have finite, increasing source times');
    }
    const buffer = renderer.renderNote(note);
    if (buffer.duration + 1 / buffer.sampleRate < duration) {
      throw new RangeError('Rendered note must cover its sounding span');
    }
    return { id: note.id, start: note.start, in: 0, duration, buffer };
  });
  return { ...track, kind: 'midi', clips };
}

export function prepareClickSource(
  track: SourceTrack,
  clicks: readonly { id: string; sourceTime: number }[],
  pulse: AudioBuffer,
): PreparedSource {
  return {
    ...track, kind: 'click',
    clips: clicks.map(click => ({
      id: click.id, start: click.sourceTime, in: 0, duration: pulse.duration, buffer: pulse,
    })),
  };
}

/** Adapt prepared recording, stem, note, and click sources to the same scheduled clip graph. */
export function prepareTransportSession(sources: readonly PreparedSource[], masterGain = 1): PreparedTransportSession {
  const buffers = new Map<string, AudioBuffer>();
  const tracks = sources.map(({ clips, ...track }) => ({
    ...track,
    clips: clips.map(({ buffer, ...clip }) => {
      const id = JSON.stringify([track.id, clip.id]);
      buffers.set(id, buffer);
      return { ...clip, assetId: id };
    }),
  }));

  return { session: { tracks, masterGain }, buffers };
}
