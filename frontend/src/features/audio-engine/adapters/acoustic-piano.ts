import { firstPitch, framesForPitch, lastPitch, sampleRate } from './acoustic-piano-layout.mjs';

const BANK_URL = '/instruments/ms-basic-grand-v1.flac';

export interface AcousticPianoBank {
  get(pitch: number): AudioBuffer | undefined;
}

/** Prepare dry held notes. The caller places and truncates them on its transport. */
export async function loadAcousticPiano(
  context: BaseAudioContext,
  signal: AbortSignal,
): Promise<AcousticPianoBank> {
  signal.throwIfAborted();
  const response = await fetch(BANK_URL, { signal });
  if (!response.ok) throw new Error('The acoustic piano download failed.');
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();

  // Decode at the asset's rate so the exact key boundaries are independent of the output device.
  const decoder = new OfflineAudioContext(1, 1, sampleRate);
  const sprite = await decoder.decodeAudioData(bytes);
  signal.throwIfAborted();
  const offsets = new Map<number, number>();
  let frameCount = 0;
  for (let pitch = firstPitch; pitch <= lastPitch; pitch++) {
    offsets.set(pitch, frameCount);
    frameCount += framesForPitch(pitch);
  }
  if (sprite.numberOfChannels !== 1 || sprite.length !== frameCount || sprite.sampleRate !== sampleRate) {
    throw new Error('The acoustic piano samples are incomplete.');
  }

  const samples = sprite.getChannelData(0);
  const cache = new Map<number, AudioBuffer>();
  return {
    get(pitch) {
      const start = offsets.get(pitch);
      if (start === undefined) return undefined;
      let buffer = cache.get(pitch);
      if (!buffer) {
        const frames = framesForPitch(pitch);
        buffer = context.createBuffer(1, frames, sampleRate);
        buffer.getChannelData(0).set(samples.subarray(start, start + frames));
        cache.set(pitch, buffer);
      }
      return buffer;
    },
  };
}
