import type { PreparedCountIn } from '../audio-engine/core';
import { createBeatMap, type BeatMapV1, type BeatMeter } from './beat-map';
import type { PreparedSource } from '../audio-engine/adapters/prepared-sources';

type ClickAccent = 'downbeat' | 'pulse' | 'subdivision';
type ClickPulse = { id: string; seconds: number; accent: ClickAccent };
type Timing =
  | { mode: 'follow'; map: BeatMapV1 }
  | { mode: 'fixed'; bpm: number; meter: BeatMeter };

interface ClickOptions {
  readonly duration: number;
  readonly subdivisions: boolean;
  readonly gain: number;
}

function appendPulse(
  pulses: ClickPulse[], beat: Omit<ClickPulse, 'accent'>, downbeat: boolean,
  subdivisions: number, next: number | null, duration: number,
): void {
  if (beat.seconds >= duration) return;
  pulses.push({ ...beat, accent: downbeat ? 'downbeat' : 'pulse' });
  if (next === null) return;
  if (subdivisions > 32) throw new RangeError('Click supports up to 32 subdivisions per pulse');
  for (let subdivision = 1; subdivision < subdivisions; subdivision++) {
    const seconds = beat.seconds + (next - beat.seconds) * subdivision / subdivisions;
    if (seconds < duration) pulses.push({ id: JSON.stringify([beat.id, subdivision]), seconds, accent: 'subdivision' });
  }
}

function followPulses(map: BeatMapV1, options: ClickOptions): ClickPulse[] {
  const grid = createBeatMap(map);
  const pulses: ClickPulse[] = [];
  for (const run of map.runs) {
    for (const [index, anchor] of run.anchors.entries()) {
      const pulse = run.firstPulse + index;
      const meter = grid.meterAt(pulse);
      const barStart = options.subdivisions && meter ? grid.barStartAt(anchor.seconds) : null;
      const barPulse = barStart && grid.secondsToPulse(barStart.seconds);
      const divisions = typeof barPulse === 'number' ? meter!.groups[pulse - barPulse] : 1;
      appendPulse(pulses, { id: JSON.stringify([anchor.id, 0]), seconds: anchor.seconds },
        anchor.downbeat === true, divisions, run.anchors[index + 1]?.seconds ?? null, options.duration);
    }
  }
  return pulses;
}

function fixedInterval(bpm: number, meter: BeatMeter): number {
  if (!Number.isFinite(bpm) || bpm < 1 || bpm > 600 || meter.groups.length === 0 ||
      meter.groups.some(group => !Number.isSafeInteger(group) || group < 1 || group > 32)) {
    throw new RangeError('Fixed click requires 1–600 BPM and valid pulse grouping');
  }
  return 60 / bpm;
}

function fixedPulses(bpm: number, meter: BeatMeter, options: ClickOptions): ClickPulse[] {
  const interval = fixedInterval(bpm, meter);
  const count = Math.ceil(options.duration / interval);
  if (count > 100_000) throw new RangeError('Fixed click passage is too long to prepare');
  const pulses: ClickPulse[] = [];
  for (let index = 0; index < count; index++) {
    const group = index % meter.groups.length;
    appendPulse(pulses, { id: String(index), seconds: index * interval }, group === 0,
      options.subdivisions ? meter.groups[group] : 1, (index + 1) * interval, options.duration);
  }
  return pulses;
}

/** Prepare a click track for the existing scheduler. Times remain in source seconds. */
export function prepareMetronome(
  id: string, timing: Timing, options: ClickOptions, sounds: Readonly<Record<ClickAccent, AudioBuffer>>,
): PreparedSource {
  if (!Number.isFinite(options.duration) || options.duration <= 0 ||
      !Number.isFinite(options.gain) || options.gain < 0 || options.gain > 2) {
    throw new RangeError('Click requires a finite duration and gain within [0, 2]');
  }
  const pulses = timing.mode === 'follow'
    ? followPulses(timing.map, options)
    : fixedPulses(timing.bpm, timing.meter, options);
  return {
    id, kind: 'click', gain: options.gain, pan: 0, mute: false, solo: false,
    clips: pulses.map(pulse => {
      const buffer = sounds[pulse.accent];
      return { id: pulse.id, start: pulse.seconds, in: 0,
        duration: Math.min(buffer.duration, options.duration - pulse.seconds), buffer };
    }),
  };
}

/** Prepare a one-bar lead-in ending at an explicit pulse, preserving its bar phase. */
export function prepareCountIn(
  trackId: string, timing: Timing, targetSeconds: number, repeat: boolean,
  sounds: Readonly<Pick<Record<ClickAccent, AudioBuffer>, 'downbeat' | 'pulse'>>,
): PreparedCountIn | null {
  if (!Number.isFinite(targetSeconds) || targetSeconds < 0) return null;
  let phase: number;
  let intervals: number[];
  if (timing.mode === 'fixed') {
    const interval = fixedInterval(timing.bpm, timing.meter);
    const gridPulse = targetSeconds / interval;
    const pulse = Math.round(gridPulse);
    if (!Number.isSafeInteger(pulse) || Math.abs(gridPulse - pulse) > 1e-8) return null;
    phase = pulse % timing.meter.groups.length;
    intervals = timing.meter.groups.map(() => interval);
  } else {
    const map = createBeatMap(timing.map);
    const targetPulse = map.secondsToPulse(targetSeconds);
    const downbeat = map.barStartAt(targetSeconds);
    if (!downbeat || targetPulse === null || !Number.isInteger(targetPulse)) return null;
    const first = map.secondsToPulse(downbeat.seconds)!;
    const meter = map.meterAt(first)!;
    phase = targetPulse - first;
    intervals = [];
    for (let group = 0; group < meter.groups.length; group++) {
      const left = map.pulseToSeconds(first + group);
      const right = map.pulseToSeconds(first + group + 1);
      if (left === null || right === null || map.meterAt(first + group) !== meter ||
          map.secondsToPulse((left + right) / 2) === null) return null;
      intervals.push(right - left);
    }
  }

  let elapsed = 0;
  const pulses = intervals.map((_, index) => {
    const group = (phase + index) % intervals.length;
    const pulse = { seconds: elapsed, buffer: group === 0 ? sounds.downbeat : sounds.pulse };
    elapsed += intervals[group];
    return pulse;
  });
  return { trackId, targetSeconds, duration: elapsed, repeat, pulses };
}
