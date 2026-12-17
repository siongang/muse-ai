import { practicePulse } from './practice-pulse.mjs';

function medianPeriod(rows) {
  const periods = rows.map(row => row.interval).sort((a, b) => a - b);
  const middle = Math.floor(periods.length / 2);
  return (periods[middle] + periods[periods.length - 1 - middle]) / 2;
}

// Offline comparison only. Look for a missing beat spread over several
// moderately stretched gaps. Follow already handles near-integer gaps.
function hasDistributedMiss(anchors, hints) {
  let cursor = 0, consecutive = 0, excess = 0;
  for (let i = 1; i < anchors.length; i++) {
    const start = anchors[i - 1], end = anchors[i], span = end - start;
    const evidence = [];
    while (cursor < hints.length && hints[cursor].time < end) {
      const hint = hints[cursor++];
      // PM2S has already combined chord tones. Also tolerate repeated rows
      // in a saved comparison without giving that time extra votes.
      if (hint.time !== evidence.at(-1)?.time) evidence.push(hint);
    }
    // A chord or a single attack cannot establish the pace of a passage.
    // PM2S window mass measures concentration, not calibrated confidence.
    const supported = evidence.length >= 2 &&
      evidence.at(-1).time - evidence[0].time >= span / 4;
    const ratio = supported ? span / medianPeriod(evidence) : 0;
    if (ratio < 1.2 || ratio > 1.65) {
      consecutive = 0;
      excess = 0;
      continue;
    }
    consecutive++;
    excess += ratio - 1;
    if (consecutive >= 2 && excess >= .7 && excess <= 1.3) return true;
  }
  return false;
}

/** Audition at most one extra pulse per four-beat Follow window. Keep
 * both edges fixed so later windows keep the exact same click times. */
export function rubatoPulse(input) {
  const result = practicePulse(input, { size: 4 });
  const recoveries = [];
  if (!result.sections.length || !input.tempo?.length) return { ...result, recoveries };
  const beats = [...new Set(input.beats.filter(Number.isFinite))].sort((a, b) => a - b);
  const hints = input.tempo.filter(row => row && Number.isFinite(row.time) &&
    Number.isFinite(row.interval) && row.interval >= 60 / 228 && row.interval <= 60 / 40 &&
    Number.isFinite(row.signal_strength) && row.signal_strength >= .65 && row.signal_strength <= 1)
    .sort((a, b) => a.time - b.time);
  let anchor = 0, onset = 0, click = 0;
  const sections = result.sections.slice();
  const updated = [];
  for (const [index, section] of result.sections.entries()) {
    const { start, end, intervals } = section;
    while (beats[anchor] < start) anchor++;
    while (hints[onset]?.time < start) onset++;
    while (result.beats[click] < start) updated.push(result.beats[click++]);
    const firstAnchor = anchor, firstOnset = onset;
    while (beats[anchor] < end) anchor++;
    while (hints[onset]?.time < end) onset++;
    // Only change an isolated local minimum. Leave a sustained tempo change,
    // a gradual acceleration and the ends of each uninterrupted run intact.
    const before = result.sections[index - 1], after = result.sections[index + 1];
    const dip = before?.end === start && after?.start === end &&
      section.bpm < .95 * Math.min(before.bpm, after.bpm);
    const step = (end - start) / (intervals + 1);
    if (dip && step >= 60 / 228 && hasDistributedMiss(
      beats.slice(firstAnchor, anchor + 1), hints.slice(firstOnset, onset)
    )) {
      sections[index] = { start, end, intervals: intervals + 1, bpm: 60 / step };
      recoveries.push({ start, end, fromBpm: section.bpm, toBpm: 60 / step });
      for (let i = 0; i <= intervals; i++) updated.push(start + step * i);
      click += intervals;
    } else {
      for (let i = 0; i < intervals; i++) updated.push(result.beats[click++]);
    }
  }
  return { ...result, sections, recoveries, beats: updated.concat(result.beats.slice(click)) };
}
