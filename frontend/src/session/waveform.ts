// Interleaved low/high amplitudes for each step of source time, in seconds.
export type Waveform =
  | { state: "loading" }
  | { state: "unavailable" }
  | { state: "ready"; peaks: Float32Array; step: number };

type Samples = Pick<AudioBuffer, "length" | "sampleRate" | "numberOfChannels" | "getChannelData">;

export async function measureWaveform(buffer: Samples, signal: AbortSignal): Promise<Waveform> {
  signal.throwIfAborted();
  // Keep fine detail at 1s zoom while bounding peak storage to 16 MB per recording.
  const stride = Math.max(1, Math.floor(buffer.sampleRate / 2000), Math.ceil(buffer.length / 2_000_000));
  const peaks = new Float32Array(2 * Math.ceil(buffer.length / stride));
  let sliceStart = performance.now();
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    let data = buffer.getChannelData(channel);
    for (let offset = 0, i = 0; offset < data.length; offset += stride, i += 2) {
      // Merge channel extrema without cancelling out-of-phase stereo signals.
      let low = peaks[i], high = peaks[i + 1];
      const end = Math.min(offset + stride, data.length);
      for (let j = offset; j < end; j++) {
        low = Math.min(low, data[j]);
        high = Math.max(high, data[j]);
      }
      peaks[i] = low;
      peaks[i + 1] = high;
      if (i % 8192 === 0 && performance.now() - sliceStart >= 8) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        signal.throwIfAborted();
        // Starting playback can detach an earlier channel view while we yield.
        if (!data.length) data = buffer.getChannelData(channel);
        sliceStart = performance.now();
      }
    }
  }
  return { state: "ready", peaks, step: stride / buffer.sampleRate };
}

// Re-bin just the visible source interval. Keep silence beyond the recording
// when the timeline extends to the end of a transcription.
export function waveformColumns({ peaks, step }: Extract<Waveform, { state: "ready" }>,
  start: number, seconds: number, width: number) {
  const columns = new Float32Array(width * 2);
  const first = start / step;
  const span = seconds / step / width;
  // Ease extrema across pixel edges. Half a bin (or half a pixel when zoomed
  // in) is enough for full amplitude, so a split transient never fades away.
  const half = Math.min(1, span) / 2;
  for (let x = 0; x < width; x++) {
    const left = first + x * span;
    const right = first + (x + 1) * span;
    const from = Math.max(0, Math.floor(left));
    const to = Math.min(peaks.length / 2, Math.ceil(right));
    let low = 0, high = 0;
    for (let i = from; i < to; i++) {
      const weight = Math.min(1, (i + 1 - left) / half, (right - i) / half);
      low = Math.min(low, peaks[2 * i] * weight);
      high = Math.max(high, peaks[2 * i + 1] * weight);
    }
    columns[2 * x] = low;
    columns[2 * x + 1] = high;
  }
  return columns;
}
