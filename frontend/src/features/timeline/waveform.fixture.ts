import { exampleSong } from "@/session/example";
import type { Waveform } from "@/session/waveform";

// Silent Storybook fixture. Shape the envelope around the example's onsets
// so the waveform, playhead and piano roll illustrate the same passage.
function examplePeaks(): Waveform {
  const song = exampleSong();
  const step = 1 / 1000;
  const peaks = new Float32Array(2 * Math.ceil(song.duration / step));
  let seed = 42;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const note of song.notes) {
    const end = Math.min(note.soundEnd + .25, song.duration);
    for (let i = Math.ceil(note.start / step); i * step < end; i++) {
      const t = i * step - note.start;
      const amplitude = note.velocity / 127 * Math.min(1, t * 90) * Math.exp(-3 * t)
        * Math.min(1, (end - i * step) * 5) * (.6 + .4 * Math.sin(35 * t + note.pitch));
      peaks[2 * i] -= amplitude * (.15 + random() * .6);
      peaks[2 * i + 1] += amplitude * (.15 + random() * .6);
    }
  }
  return { state: "ready", peaks, step };
}

export const previewWaveform = examplePeaks();
