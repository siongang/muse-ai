// Offline listening experiment. All timestamps refer to the original performance.
const median = values => {
  const ordered = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return ordered.length ? (ordered[mid] + ordered[ordered.length - 1 - mid]) / 2 : undefined;
};
const minPeriod = 60 / 228, maxPeriod = 60 / 40;
const reasonable = period => period >= minPeriod && period <= maxPeriod;

/** The optional interval predictions set the pulse scale, never the downbeat phase.
 * Collapse onset evidence within each detected interval so dense runs don't get extra votes.
 * Detected anchors bound the click, including after a long silence.
 */
export function practicePulse({ beats, tempo = [], duration }, { size = 8, steady = false } = {}) {
  if (![4, 8, 16].includes(size) || !Number.isFinite(duration) || duration <= 0) {
    throw new RangeError('Expected a positive duration and a 4, 8 or 16 pulse window');
  }
  const valid = time => Number.isFinite(time) && time >= 0 && time < duration;
  const anchors = [...new Set(beats.filter(valid))].sort((a, b) => a - b);
  const predictions = tempo.filter(row => row && valid(row.time) && reasonable(row.interval))
    .sort((a, b) => a.time - b.time);
  let cursor = 0;
  const gaps = anchors.slice(1).map((end, i) => {
    const start = anchors[i], span = end - start;
    const evidence = [];
    while (cursor < predictions.length && predictions[cursor].time < end) {
      const row = predictions[cursor++];
      if (row.time >= start) evidence.push(row.interval);
    }
    return { start, end, span, hint: median(evidence) };
  });
  const period = gap => gap.hint ?? (reasonable(gap.span) ? gap.span : undefined);
  const typical = median(gaps.map(period).filter(reasonable));
  const result = { beats: [], downbeats: [], sections: [], supportedIntervals: gaps.filter(g => g.hint).length };
  if (gaps.length < 3 || !typical) return result;

  const runs = [[]];
  for (const [i, gap] of gaps.entries()) {
    const local = median(gaps.slice(Math.max(i - 4, 0), i + 5).map(period).filter(reasonable)) ?? typical;
    const run = runs.at(-1);
    if (!run.length) run.push({ time: gap.start, index: 0 });
    if (gap.span > 4 * local || gap.span > 3) {
      runs.push([]);
      continue;
    }
    const last = run.at(-1);
    const elapsed = gap.end - last.time;
    if (elapsed < Math.max(minPeriod * .85, local * .56)) continue;
    // Insert a missing pulse only for an approximately integral multiple. A
    // pianist stretching one beat is otherwise allowed to keep that beat.
    const ratio = elapsed / local;
    const multiple = Math.round(ratio);
    const increment = multiple >= 2 && multiple <= 4 && Math.abs(ratio - multiple) <= .22
      && (!gap.hint || gap.hint < elapsed * .7) ? multiple : 1;
    run.push({ time: gap.end, index: last.index + increment });
  }

  for (const run of runs) {
    if (run.length < 4) continue;
    const first = run[0], last = run.at(-1);
    if (steady) {
      const count = Math.floor((last.time - first.time) / typical + 1e-8);
      const end = first.time + count * typical;
      result.sections.push({ start: first.time, end, bpm: 60 / typical, intervals: count });
      for (let i = 0; i <= count; i++) result.beats.push(first.time + i * typical);
      continue;
    }
    let left = first;
    for (const right of run.slice(1)) {
      if (right !== last && (right.index - left.index < size || last.index - right.index < size / 2)) continue;
      const span = right.time - left.time;
      const nominal = right.index - left.index;
      // Round the count rather than clamping the last interval, preserving both anchors.
      const count = Math.min(Math.floor(span / minPeriod + 1e-8),
        Math.max(Math.ceil(span / maxPeriod - 1e-8), nominal));
      if (count < 1) continue;
      const interval = span / count;
      result.sections.push({ start: left.time, end: right.time, bpm: 60 / interval, intervals: count });
      for (let i = 0; i < count; i++) result.beats.push(left.time + i * interval);
      left = right;
    }
    if (left === last) result.beats.push(last.time);
  }
  return result;
}

/** Explicit user grouping only. A long break restarts counting at the next supported section. */
export function groupPulse(pulse, meter, phase = 0) {
  if (![2, 3, 4, 6].includes(meter) || !Number.isInteger(phase) || phase < 0 || phase >= meter) {
    return { ...pulse, downbeats: [], measures: [] };
  }
  const downbeats = [], measures = [];
  let index = 0, start, previousEnd;
  for (const section of pulse.sections) {
    if (section.start !== previousEnd) {
      index = 0;
      start = undefined;
    }
    const step = (section.end - section.start) / section.intervals;
    for (let i = 0; i < section.intervals; i++, index++) {
      if (index % meter !== phase) continue;
      const time = section.start + i * step;
      downbeats.push(time);
      if (start !== undefined) measures.push({ number: measures.length + 1, start, end: time });
      start = time;
    }
    previousEnd = section.end;
  }
  return { ...pulse, downbeats, measures };
}
