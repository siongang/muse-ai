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

function fixedPulses(bpm: number, meter: BeatMeter, options: ClickOptions): ClickPulse[] {
  if (!Number.isFinite(bpm) || bpm < 1 || bpm > 600 || meter.groups.length === 0 ||
      meter.groups.some(group => !Number.isSafeInteger(group) || group < 1 || group > 32)) {
    throw new RangeError('Fixed click requires 1–600 BPM and valid pulse grouping');
  }
  const interval = 60 / bpm;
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
