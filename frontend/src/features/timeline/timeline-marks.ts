import type { Song } from "@/session/song";

type Window = Pick<Song, "bpm" | "tempoMap"> & { start: number; seconds: number };

// Count quarter notes in source time. For untimed audio use a power-of-two seconds grid.
export function timelineMarks({ start, seconds, bpm, tempoMap }: Window) {
  const musical = !!tempoMap?.length || !!bpm;
  const end = start + seconds;
  const interval = musical ? 60 / (bpm || 120) : 2 ** Math.ceil(Math.log2(seconds / 8));
  let segment = { time: 0, beat: 0, interval };
  const beatAt = (time: number) => segment.beat + (time - segment.time) / segment.interval;
  const segments = [segment];
  let first = beatAt(start);
  for (const change of tempoMap ?? []) {
    if (change.time >= end) break;
    segment = { time: change.time, beat: beatAt(change.time), interval: change.microsecondsPerQuarter / 1e6 };
    if (change.time <= start) first = beatAt(start);
    segments.push(segment);
  }

  // Increase spacing across the entire window instead of truncating long songs.
  const last = beatAt(end);
  segment = segments[0];
  const stride = Math.max(1, 2 ** Math.ceil(Math.log2((last - first) / 32)));
  const marks = [];
  let next = 1;
  for (let index = Math.floor(first / stride) * stride; index < last; index += stride) {
    while (next < segments.length && segments[next].beat <= index) segment = segments[next++];
    const at = segment.time + (index - segment.beat) * segment.interval;
    marks.push({ index, at, left: (at - start) / seconds * 100, label: musical ? index + 1 : Number(at.toFixed(3)) + "s" });
  }
  return marks;
}
