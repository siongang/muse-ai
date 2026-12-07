export interface BeatAnchor {
  readonly id: string;
  readonly seconds: number;
  readonly bar?: number;
  readonly downbeat?: boolean;
}

export interface BeatMeter {
  /** Denominator of the notated unit. For 6/8 this is 8. */
  readonly unit: number;
  /** Number of notated units in each pulse. For a two-pulse 6/8 bar this is [3, 3]. */
  readonly groups: readonly number[];
}

export interface BeatRun {
  readonly firstPulse: number;
  readonly anchors: readonly BeatAnchor[];
}

export interface BeatMapV1 {
  readonly version: 1;
  readonly revision: string;
  readonly provenance: { readonly kind: 'authored' | 'estimated' | 'corrected'; readonly source: string };
  readonly runs: readonly BeatRun[];
  readonly meters: readonly { readonly from: string; readonly meter: BeatMeter | null }[];
}

function floorIndex<T>(items: readonly T[], target: number, key: (item: T) => number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (key(items[mid]) <= target) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

function validate(map: BeatMapV1): void {
  if (map.version !== 1 || !map.revision.trim() || !map.provenance.source.trim() ||
      !['authored', 'estimated', 'corrected'].includes(map.provenance.kind)) {
    throw new RangeError('Beat map requires supported version, revision and provenance');
  }
  let lastPulse = -Infinity;
  let lastSeconds = -Infinity;
  const pulsesById = new Map<string, number>();
  for (const { firstPulse, anchors } of map.runs) {
    if (!Number.isSafeInteger(firstPulse) || !Number.isSafeInteger(firstPulse + anchors.length - 1) ||
        firstPulse <= lastPulse || anchors.length === 0) {
      throw new RangeError('Beat runs must be nonempty with strictly increasing integer pulses');
    }
    for (const [index, anchor] of anchors.entries()) {
      if (!anchor.id.trim() || pulsesById.has(anchor.id) ||
          !Number.isFinite(anchor.seconds) || anchor.seconds < 0 || anchor.seconds <= lastSeconds ||
          (anchor.bar !== undefined && !Number.isSafeInteger(anchor.bar)) ||
          (anchor.downbeat !== undefined && typeof anchor.downbeat !== 'boolean')) {
        throw new RangeError('Beat anchors require unique IDs, increasing source seconds and valid bar labels');
      }
      lastSeconds = anchor.seconds;
      lastPulse = firstPulse + index;
      pulsesById.set(anchor.id, lastPulse);
    }
  }
  let previousMeterPulse = -Infinity;
  for (const { from, meter } of map.meters) {
    const pulse = pulsesById.get(from);
    if (pulse === undefined || pulse <= previousMeterPulse ||
        (meter && (!Number.isSafeInteger(meter.unit) || !Number.isInteger(Math.log2(meter.unit)) ||
          meter.groups.length === 0 || meter.groups.some(group => !Number.isSafeInteger(group) || group < 1)))) {
      throw new RangeError('Meter changes require ordered anchors and valid pulse grouping');
    }
    previousMeterPulse = pulse;
  }
}

/** Immutable lookup data for a validated beat-map revision. Coordinates do not extrapolate. */
export function createBeatMap(map: BeatMapV1) {
  validate(map);
  const runs = map.runs.map(run => ({
    firstPulse: run.firstPulse,
    anchors: run.anchors.map(anchor => Object.freeze({ ...anchor })),
    downbeats: run.anchors.flatMap((anchor, index) => anchor.downbeat === true ? [index] : []),
  }));
  const pulsesById = new Map(runs.flatMap(run =>
    run.anchors.map((anchor, index) => [anchor.id, run.firstPulse + index] as const)));
  const meters = map.meters.map(({ from, meter }) => ({
    fromPulse: pulsesById.get(from)!,
    meter: meter && Object.freeze({ unit: meter.unit, groups: Object.freeze([...meter.groups]) }),
  }));
  const runForSeconds = (seconds: number) => runs[floorIndex(runs, seconds, run => run.anchors[0].seconds)];
  const runForPulse = (pulse: number) => {
    if (!Number.isFinite(pulse)) return undefined;
    const run = runs[floorIndex(runs, pulse, run => run.firstPulse)];
    return run && pulse <= run.firstPulse + run.anchors.length - 1
      ? run : undefined;
  };

  function secondsToPulse(seconds: number): number | null {
    if (!Number.isFinite(seconds)) return null;
    const run = runForSeconds(seconds);
    if (!run) return null;
    const index = floorIndex(run.anchors, seconds, anchor => anchor.seconds);
    const left = run.anchors[index].seconds;
    if (seconds === left) return run.firstPulse + index;
    const right = run.anchors[index + 1]?.seconds;
    return right === undefined ? null : run.firstPulse + index + (seconds - left) / (right - left);
  }

  function pulseToSeconds(pulse: number): number | null {
    const run = runForPulse(pulse);
    if (!run) return null;
    const index = Math.floor(pulse) - run.firstPulse;
    const left = run.anchors[index].seconds;
    const fraction = pulse - (run.firstPulse + index);
    if (fraction === 0) return left;
    return left + fraction * (run.anchors[index + 1].seconds - left);
  }

  function meterSegment(pulse: number) {
    return meters[floorIndex(meters, pulse, meter => meter.fromPulse)];
  }

  function meterAt(pulse: number): BeatMeter | null {
    return runForPulse(pulse) ? meterSegment(pulse)?.meter ?? null : null;
  }

  function barStartAt(seconds: number): BeatAnchor | null {
    const pulse = secondsToPulse(seconds);
    if (pulse === null) return null;
    const run = runForPulse(pulse)!;
    const segment = meterSegment(pulse);
    if (!segment?.meter) return null;
    const index = run.downbeats[floorIndex(run.downbeats, pulse - run.firstPulse, index => index)];
    if (index === undefined) return null;
    const beat = run.firstPulse + index;
    return beat >= segment.fromPulse && pulse - beat < segment.meter.groups.length
      ? run.anchors[index] : null;
  }

  return Object.freeze({ revision: map.revision, secondsToPulse, pulseToSeconds, meterAt, barStartAt });
}
