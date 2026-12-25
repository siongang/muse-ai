import type { Song } from './song';

export type Chord = {
  start: number;
  end: number;
  symbol: string;
  quality: string;
  root: string;
  bass: string;
  tones: string[];
  intervals: string[];
  pitches: number[];
};

export function chordIndexAt(chords: readonly Chord[], position: number): number {
  let low = 0;
  let high = chords.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (chords[middle].end <= position) low = middle + 1;
    else high = middle;
  }
  return low < chords.length && chords[low].start <= position && position < chords[low].end ? low : -1;
}

const PITCH_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURALS = [0, 2, 4, 5, 7, 9, 11];
const CHORDS = [
  { suffix: '', quality: 'Major', steps: [0, 4, 7], intervals: ['1', '3', '5'] },
  { suffix: 'm', quality: 'Minor', steps: [0, 3, 7], intervals: ['1', '♭3', '5'] },
  { suffix: 'dim', quality: 'Diminished', steps: [0, 3, 6], intervals: ['1', '♭3', '♭5'] },
  { suffix: 'aug', quality: 'Augmented', steps: [0, 4, 8], intervals: ['1', '3', '♯5'] },
  { suffix: 'sus2', quality: 'Suspended second', steps: [0, 2, 7], intervals: ['1', '2', '5'] },
  { suffix: 'sus4', quality: 'Suspended fourth', steps: [0, 5, 7], intervals: ['1', '4', '5'] },
  { suffix: 'maj7', quality: 'Major seventh', steps: [0, 4, 7, 11], intervals: ['1', '3', '5', '7'] },
  { suffix: 'm7', quality: 'Minor seventh', steps: [0, 3, 7, 10], intervals: ['1', '♭3', '5', '♭7'] },
  { suffix: '7', quality: 'Dominant seventh', steps: [0, 4, 7, 10], intervals: ['1', '3', '5', '♭7'] },
  { suffix: 'mMaj7', quality: 'Minor-major seventh', steps: [0, 3, 7, 11], intervals: ['1', '♭3', '5', '7'] },
  { suffix: 'm7♭5', quality: 'Half-diminished seventh', steps: [0, 3, 6, 10], intervals: ['1', '♭3', '♭5', '♭7'] },
  { suffix: 'dim7', quality: 'Diminished seventh', steps: [0, 3, 6, 9], intervals: ['1', '♭3', '♭5', '♭♭7'] },
  { suffix: '6', quality: 'Major sixth', steps: [0, 4, 7, 9], intervals: ['1', '3', '5', '6'] },
  { suffix: 'm6', quality: 'Minor sixth', steps: [0, 3, 7, 9], intervals: ['1', '♭3', '5', '6'] },
  { suffix: 'add9', quality: 'Added ninth', steps: [0, 4, 7, 14], intervals: ['1', '3', '5', '9'] },
  { suffix: 'madd9', quality: 'Minor added ninth', steps: [0, 3, 7, 14], intervals: ['1', '♭3', '5', '9'] },
  { suffix: 'maj9', quality: 'Major ninth', steps: [0, 4, 7, 11, 14], intervals: ['1', '3', '5', '7', '9'] },
  { suffix: 'm9', quality: 'Minor ninth', steps: [0, 3, 7, 10, 14], intervals: ['1', '♭3', '5', '♭7', '9'] },
  { suffix: '9', quality: 'Dominant ninth', steps: [0, 4, 7, 10, 14], intervals: ['1', '3', '5', '♭7', '9'] },
  { suffix: 'm11', quality: 'Minor eleventh', steps: [0, 3, 7, 10, 14, 17], intervals: ['1', '♭3', '5', '♭7', '9', '11'] },
  { suffix: '13', quality: 'Dominant thirteenth', steps: [0, 4, 7, 10, 14, 21], intervals: ['1', '3', '5', '♭7', '9', '13'] },
];

const CANDIDATES = PITCH_NAMES.flatMap((_, root) => CHORDS.map(chord => {
  const classes = chord.steps.map(step => (root + step) % 12);
  const mask = classes.reduce((sum, pitchClass) => sum | 1 << pitchClass, 0);
  return { ...chord, root, classes, mask };
}));
const GROUP_SECONDS = .065;
const MIN_CHORD_SECONDS = .13;
const TRANSCRIBED_MIN_CHORD_SECONDS = .27;
const PASSING_VOICING_SECONDS = .35;
const ROLL_SECONDS = .19;
const ROLL_ATTACK_SECONDS = .25;
const MIN_POLYPHONY_SECONDS = .04;
const MAX_NOTE_WEIGHT = .53 + 127 / 190;
const ARPEGGIO_ATTACK_GAP_SECONDS = .18;
const ARPEGGIO_ATTACK_DECAY_SECONDS = .85;
const MIN_ARPEGGIO_ATTACK_GROUPS = 5;
const MIN_REPEATED_ATTACK_WEIGHT = .35;

function hasMultipleClasses(mask: number) {
  return (mask & (mask - 1)) !== 0;
}

export function pitchName(pitch: number): string {
  return pitch >= 0 && pitch <= 127 && Number.isInteger(pitch)
    ? `${PITCH_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`
    : '';
}

function spellTone(root: number, step: number, interval: string): string {
  const degree = Number(interval.replace(/[♭♯]/g, '')) - 1;
  const rootLetter = LETTERS.indexOf(PITCH_NAMES[root][0]);
  const letter = (rootLetter + degree) % 7;
  const accidental = ((root + step - NATURALS[letter] + 18) % 12) - 6;
  return LETTERS[letter] + (accidental < 0 ? '♭'.repeat(-accidental) : '♯'.repeat(accidental));
}

type Voices = {
  down: Float64Array;
  held: Float64Array;
  released: Float64Array;
  releaseWeights: Float64Array;
};

type ArpeggioEvidence = {
  onsets: Float64Array;
  attackWeights: Float64Array;
  start: number;
};

type Voicing = { chord: Chord; bassPitch: number; toneMask: number };

function recognize(
  { down, held, released, releaseWeights }: Voices,
  start: number, end: number, roll: boolean, previous?: Chord,
  arpeggio?: ArpeggioEvidence,
): Voicing | null {
  const weights = new Float64Array(12);
  const pitches: number[] = [];
  const pitchWeights = new Float64Array(128);
  let downMask = 0;
  let recentClasses = 0;
  let repeatedClasses = 0;
  for (let pitch = 0; pitch < down.length; pitch++) {
    if (down[pitch] > 0) downMask |= 1 << (pitch % 12);
  }
  // A held pedal can bridge a chord, but newly struck notes should outweigh its residue.
  const pedalWeight = hasMultipleClasses(downMask) ? .24 : .66;
  const bassAnchor = arpeggio ? down.findIndex((weight, pitch) => weight > .15 || held[pitch] > .15) : -1;
  for (let pitch = 0; pitch < down.length; pitch++) {
    // Overlapping note records on one key are bounded to a single voice.
    const sounding = Math.max(0, Math.min(down[pitch], MAX_NOTE_WEIGHT),
      Math.min(held[pitch], MAX_NOTE_WEIGHT) * pedalWeight);
    const age = start - released[pitch];
    const ringing = roll && age < ROLL_SECONDS
      ? releaseWeights[pitch] * .63 * (1 - age / ROLL_SECONDS)
      : 0;
    let weight = Math.max(sounding, ringing);
    const pitchClass = pitch % 12;
    if (arpeggio) {
      // Follow attacks through key release while the pedal still carries the tone.
      // Keep the sounding bass present as upper notes move through several octaves.
      const attackAge = Math.max(0, start - arpeggio.onsets[pitch]);
      const recentAttack = arpeggio.onsets[pitch] >= arpeggio.start &&
        (down[pitch] > .15 || held[pitch] > .15 || age < ROLL_SECONDS)
        ? arpeggio.attackWeights[pitch] * Math.max(0, 1 - attackAge / ARPEGGIO_ATTACK_DECAY_SECONDS)
        : 0;
      const bassWeight = pitch === bassAnchor ? Math.min(MAX_NOTE_WEIGHT, Math.max(down[pitch], held[pitch])) : 0;
      weight = Math.max(recentAttack, bassWeight);
      if (recentAttack >= MIN_REPEATED_ATTACK_WEIGHT) {
        const pitchClassMask = 1 << pitchClass;
        repeatedClasses |= recentClasses & pitchClassMask;
        recentClasses |= pitchClassMask;
      }
    }
    if (weight <= .15) continue;
    pitchWeights[pitch] = weight;
    weights[pitchClass] = Math.max(weights[pitchClass], weight) +
      (arpeggio ? .3 : .15) * Math.min(weights[pitchClass], weight);
    pitches.push(pitch);
  }
  const strongest = Math.max(...weights);
  if (strongest <= 0 || (arpeggio && !hasMultipleClasses(repeatedClasses))) return null;
  const bassPitch = bassAnchor >= 0 ? bassAnchor : pitches.find(pitch => down[pitch] > .16 ||
    Math.min(held[pitch], MAX_NOTE_WEIGHT) * pedalWeight >= strongest * .34 ||
    pitchWeights[pitch] >= strongest * .45);
  const bass = (bassPitch ?? pitches[0]) % 12;
  let mask = 0;
  let count = 0;
  let total = 0;
  for (let pitchClass = 0; pitchClass < weights.length; pitchClass++) {
    total += weights[pitchClass];
    if (weights[pitchClass] >= strongest * .28) {
      mask |= 1 << pitchClass;
      count++;
    }
  }
  if (count < 3) return null;

  let match: (typeof CANDIDATES)[number] | null = null;
  let best = -Infinity;
  for (const candidate of CANDIDATES) {
    if ((mask & candidate.mask) !== candidate.mask) continue;
    const includesBass = candidate.classes.includes(bass);
    // The bass and at least two pitch classes played in multiple octaves corroborate a rolling harmony.
    if (arpeggio && (!includesBass || !hasMultipleClasses(candidate.mask & repeatedClasses))) continue;
    const covered = candidate.classes.reduce((sum, pitchClass) => sum + weights[pitchClass], 0) / total;
    const suffix = candidate.suffix;
    const symbol = PITCH_NAMES[candidate.root] + suffix;
    const continues = previous && (previous.symbol === symbol || previous.symbol.startsWith(symbol + '/'));
    if (covered < ((roll || arpeggio) && continues ? .68 : .72)) continue;
    const score = covered + (candidate.root === bass ? (roll ? .19 : .14) : 0)
      + (includesBass ? .04 : -.13)
      + (continues ? (roll || arpeggio ? .115 : .025) : 0)
      - (suffix.startsWith('sus') || suffix.includes('add') ? .025 : 0)
      - (suffix === '6' || suffix === 'm6' ? .016 : 0);
    if (score > best) {
      best = score;
      match = candidate;
    }
  }
  if (!match) return null;
  const root = PITCH_NAMES[match.root];
  const tones = match.steps.map((step, index) => spellTone(match.root, step, match.intervals[index]));
  const bassName = tones[match.classes.indexOf(bass)] ?? PITCH_NAMES[bass];
  return {
    bassPitch: bassPitch ?? pitches[0],
    toneMask: match.mask,
    chord: {
      start, end, root, bass: bassName, tones, intervals: [...match.intervals], quality: match.quality,
      symbol: root + match.suffix + (bass === match.root ? '' : `/${bassName}`),
      pitches: pitches.filter(pitch => match.classes.includes(pitch % 12) || pitch === bassPitch),
    },
  };
}

type NoteBoundary = { time: number; pitch: number; key: number; pedal: number };

type SoundingFrame = { start: number; end: number; mask: number; bass: number };
type ChordEvidence = Omit<Voicing, 'chord'> & { phraseStart: number; freshTones: number; freshBass: boolean };

function pitchMask(pitches: number[]) {
  return pitches.reduce((mask, pitch) => mask | 1 << (pitch % 12), 0);
}

function supportedChange(evidence: ChordEvidence, previous?: ChordEvidence) {
  const fresh = evidence.freshTones;
  // Three newly struck classes can establish a chord on their own. A quick legato
  // change can instead articulate a new bass and a changed chord tone over shared voices.
  if (hasMultipleClasses(fresh & (fresh - 1))) return true;
  const bass = evidence.bassPitch % 12;
  if (!previous || !evidence.freshBass || previous.bassPitch % 12 === bass || !hasMultipleClasses(fresh)) return false;
  const newTones = evidence.toneMask & ~previous.toneMask;
  return previous.toneMask === evidence.toneMask || (fresh & newTones & ~(1 << bass)) !== 0;
}

function keepsChordTones(frames: SoundingFrame[], start: number, end: number, evidence: ChordEvidence) {
  const { toneMask, bassPitch } = evidence;
  const bass = bassPitch % 12;
  let time = start;
  let low = 0;
  let high = frames.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (frames[middle].end <= time) low = middle + 1;
    else high = middle;
  }
  for (let i = low; i < frames.length && time < end; i++) {
    const frame = frames[i];
    if (frame.start > time) return false;
    const soundingTones = frame.mask & toneMask;
    // Losing the lowest octave can briefly expose a different bass. Treat that as
    // continuity only while the full chord is still voiced above it.
    const supportedBass = frame.bass === bass ? hasMultipleClasses(soundingTones)
      : soundingTones === toneMask && (toneMask & (1 << frame.bass)) !== 0;
    if (!supportedBass) return false;
    time = frame.end;
  }
  return time >= end;
}

function stabilizeTranscribedChords(chords: Chord[], evidenceByChord: Map<Chord, ChordEvidence>, frames: SoundingFrame[]) {
  const result: Chord[] = [];
  for (let i = 0; i < chords.length; i++) {
    const chord = chords[i];
    const previous = result.at(-1);
    const evidence = evidenceByChord.get(chord)!;
    const previousEvidence = previous && evidenceByChord.get(previous);
    const samePhrase = previousEvidence?.phraseStart === evidence.phraseStart;
    const gap = previous ? chord.start - previous.end : Infinity;
    const fresh = supportedChange(evidence, samePhrase && gap <= ROLL_SECONDS ? previousEvidence : undefined);
    const next = chords[i + 1];
    // A passing voice or release can momentarily spell a different chord over the same bass.
    if (previous && previousEvidence && samePhrase && !fresh && next?.symbol === previous.symbol &&
        evidenceByChord.get(next)?.phraseStart === evidence.phraseStart &&
        next.start - previous.end <= PASSING_VOICING_SECONDS &&
        keepsChordTones(frames, previous.end, next.start, previousEvidence)) {
      previous.end = next.end;
      i++;
      continue;
    }
    if (previous?.symbol === chord.symbol && samePhrase && gap <= ROLL_SECONDS) {
      previous.end = chord.end;
      continue;
    }
    const minimum = fresh ? MIN_CHORD_SECONDS : TRANSCRIBED_MIN_CHORD_SECONDS;
    if (chord.end - chord.start < minimum) continue;
    // Carry a supported bass and another chord tone through a short unlabelled transition.
    if (previous && previousEvidence && samePhrase && gap <= TRANSCRIBED_MIN_CHORD_SECONDS &&
        keepsChordTones(frames, previous.end, chord.start, previousEvidence)) previous.end = chord.start;
    result.push(chord);
  }
  return result;
}

/** Estimate chord spans from sounding MIDI notes. Silence and unsupported voicings are gaps. */
export function analyzeChords(song: Song): Chord[] {
  if (!Number.isFinite(song.duration) || song.duration <= 0) return [];
  const events: NoteBoundary[] = [];
  for (const note of song.notes) {
    if (!Number.isInteger(note.pitch) || note.pitch < 0 || note.pitch > 127 ||
        ![note.start, note.end, note.soundEnd, note.velocity].every(Number.isFinite) ||
        note.start < 0 || note.end <= note.start || note.velocity <= 0) continue;
    const end = Math.min(note.end, song.duration);
    const soundEnd = Math.min(Math.max(note.end, note.soundEnd), song.duration);
    if (soundEnd - note.start < .045) continue;
    const weight = .53 + Math.min(note.velocity, 127) / 190;
    events.push({ time: note.start, pitch: note.pitch, key: weight, pedal: 0 });
    events.push({ time: end, pitch: note.pitch, key: -weight, pedal: soundEnd > end ? weight : 0 });
    if (soundEnd > end) events.push({ time: soundEnd, pitch: note.pitch, key: 0, pedal: -weight });
    if (soundEnd + ROLL_SECONDS < song.duration) {
      events.push({ time: soundEnd + ROLL_SECONDS, pitch: note.pitch, key: 0, pedal: 0 });
    }
  }
  events.sort((a, b) => a.time - b.time || b.key - a.key);

  const transcribedSource = song.kind === 'audio';
  const chords: Chord[] = [];
  const sparseAttacks = new Set<Chord>();
  const chordEvidence = new Map<Chord, ChordEvidence>();
  const frames: SoundingFrame[] = [];
  const down = new Float64Array(128);
  const held = new Float64Array(128);
  const released = new Float64Array(128).fill(-Infinity);
  const releaseWeights = new Float64Array(128);
  const onsets = new Float64Array(128).fill(-Infinity);
  const arpeggio = { onsets, attackWeights: new Float64Array(128), start: 0 };
  const voices = { down, held, released, releaseWeights };
  const keyDownVoices = { ...voices, held: new Float64Array(128) };
  let lastSilence = 0;
  let overlapStart = 0;
  let lastOverlap = -Infinity;
  let lastAttack = -Infinity;
  let arpeggioAttackGroups = 0;
  let index = 0;
  while (index < events.length) {
    const start = events[index].time;
    const attack = events[index].key > 0;
    let attackClasses = 0;
    let attackClassCount = 0;
    do {
      const boundary = events[index++];
      down[boundary.pitch] += boundary.key;
      held[boundary.pitch] += boundary.pedal;
      if (boundary.key > 0) {
        onsets[boundary.pitch] = boundary.time;
        arpeggio.attackWeights[boundary.pitch] = boundary.key;
        const pitchClassMask = 1 << (boundary.pitch % 12);
        if (!(attackClasses & pitchClassMask)) attackClassCount++;
        attackClasses |= pitchClassMask;
      } else if ((boundary.key < 0 && boundary.pedal === 0) || boundary.pedal < 0) {
        released[boundary.pitch] = boundary.time;
        releaseWeights[boundary.pitch] = Math.max(-boundary.key, -boundary.pedal);
      }
    } while (index < events.length && (events[index].time === start ||
             (attack && events[index].key > 0 && events[index].time <= start + GROUP_SECONDS)));
    if (index === events.length) break;
    if (transcribedSource && attack) {
      if (attackClassCount >= 3) {
        arpeggio.start = start;
        arpeggioAttackGroups = 0;
      } else {
        arpeggioAttackGroups = start - lastAttack <= ARPEGGIO_ATTACK_GAP_SECONDS ? arpeggioAttackGroups + 1 : 1;
      }
      lastAttack = start;
    }

    const end = events[index].time;
    let sounding = 0;
    let soundingBass = -1;
    let pedalExtended = false;
    for (let pitch = 0; pitch < down.length; pitch++) {
      const pedalHeld = held[pitch] > .15;
      if (down[pitch] > .15 || pedalHeld) {
        if (soundingBass === -1) soundingBass = pitch % 12;
        sounding |= 1 << (pitch % 12);
      }
      pedalExtended ||= pedalHeld;
    }
    if (!sounding) {
      lastSilence = end;
      lastOverlap = -Infinity;
      arpeggio.start = end;
      arpeggioAttackGroups = 0;
      continue;
    }
    if (transcribedSource) frames.push({ start, end, mask: sounding, bass: soundingBass });
    const polyphonic = hasMultipleClasses(sounding);
    if (polyphonic && lastOverlap !== start) overlapStart = start;
    if (polyphonic) lastOverlap = end;
    const roll = start - lastOverlap < ROLL_SECONDS && lastOverlap - overlapStart >= MIN_POLYPHONY_SECONDS;
    const last = chords.at(-1);
    const previous = last && last.end >= lastSilence && start - last.end < ROLL_SECONDS ? last : undefined;
    // Use attack evidence during an ongoing pedaled roll. A fresh block chord resets the roll.
    const rolling = arpeggioAttackGroups >= MIN_ARPEGGIO_ATTACK_GROUPS &&
      end - lastAttack <= ARPEGGIO_ATTACK_GAP_SECONDS && polyphonic && pedalExtended;
    const rolled = rolling ? recognize(voices, start, end, false, previous, arpeggio) : null;
    // A self-contained attack can establish a new chord over old pedal tails.
    // Keep that reading while the keys support it, without stripping pedal tones from a continuing chord.
    const pressed = !rolled && pedalExtended && (attackClassCount >= 3 || previous)
      ? recognize(keyDownVoices, start, end, false, previous) : null;
    const freshVoicing = pressed && attackClassCount >= 3 &&
      pressed.chord.pitches.every(pitch => attackClasses & (1 << (pitch % 12)));
    const strict = rolled ?? (pressed && (freshVoicing || pressed.chord.symbol === previous?.symbol)
      ? pressed : recognize(voices, start, end, false, previous));
    const estimated = roll && !strict ? recognize(voices, start, end, true, previous) : null;
    // Released tones can complete a roll or bridge choppy releases of the same harmony.
    // A complete sounding voicing supersedes the released evidence.
    const voicing = strict ?? (estimated && (!previous || estimated.chord.symbol === previous.symbol) ? estimated : null);
    if (!voicing) continue;
    const { chord, bassPitch, toneMask } = voicing;
    if (previous?.symbol === chord.symbol &&
        (start - previous.end <= GROUP_SECONDS || voicing === estimated)) {
      previous.end = chord.end;
    } else {
      // Place a rolled harmony at its first supported attack within this contiguous phrase.
      if (voicing === estimated || attack) {
        const attackWindow = voicing === estimated ? ROLL_ATTACK_SECONDS : GROUP_SECONDS * 2;
        const lowerBound = Math.max(lastSilence, last?.end ?? 0, start - attackWindow);
        for (const pitch of chord.pitches) {
          const onset = onsets[pitch];
          if (onset >= lowerBound) chord.start = Math.min(chord.start, onset);
        }
      }
      chords.push(chord);
      if (transcribedSource) {
        const earliestAttack = Math.max(lastSilence, last?.end ?? 0, start - GROUP_SECONDS * 2);
        const freshPitches = chord.pitches.filter(pitch => onsets[pitch] >= earliestAttack &&
          onsets[pitch] <= start + GROUP_SECONDS);
        chordEvidence.set(chord, {
          phraseStart: lastSilence, bassPitch, toneMask,
          freshTones: pitchMask(freshPitches) & toneMask,
          freshBass: freshPitches.includes(bassPitch),
        });
      }
      if (!hasMultipleClasses(attackClasses)) sparseAttacks.add(chord);
    }
  }
  const stable: Chord[] = [];
  for (let i = 0; i < chords.length; i++) {
    const current = chords[i];
    const before = stable.at(-1);
    const after = chords[i + 1];
    // A brief upper melody extension over the same continuing harmony need not split the label.
    if (before && after && sparseAttacks.has(current) &&
        before.end === current.start && current.end === after.start &&
        before.symbol === after.symbol && before.root === current.root && before.bass === current.bass &&
        current.end - current.start <= .28 &&
        before.intervals.every(interval => current.intervals.includes(interval))) {
      before.end = after.end;
      i++;
    } else if (before && sparseAttacks.has(current) && before.end === current.start &&
               current.end - current.start <= ROLL_SECONDS && before.end - before.start >= .28 &&
               before.root === current.root && before.bass === current.bass &&
               current.intervals.every(interval => before.intervals.includes(interval))) {
      // A release or single rearticulation does not establish a new harmony.
      before.end = current.end;
    } else {
      stable.push(current);
    }
  }
  return transcribedSource ? stabilizeTranscribedChords(stable, chordEvidence, frames)
    : stable.filter(chord => chord.end - chord.start >= MIN_CHORD_SECONDS);
}

export function chordAt(chords: readonly Chord[], position: number) {
  const active = chordIndexAt(chords, position);
  // Bridge brief gaps with a labeled reminder, without extending a detected interval.
  const upcoming = active < 0 ? chords.findIndex(chord => chord.start > position) : -1;
  const previous = (upcoming < 0 ? chords.length : upcoming) - 1;
  const recent = previous >= 0 && position - chords[previous].end <= 1;
  const index = active >= 0 ? active : recent ? previous : upcoming;
  const chord = index >= 0 ? chords[index] : undefined;
  let nextIndex = index + 1;
  while (nextIndex < chords.length && chords[nextIndex].symbol === chord?.symbol) nextIndex++;
  const next = chord && nextIndex < chords.length ? chords[nextIndex] : undefined;
  const status = active >= 0 ? "Estimated chord" : recent ? "Last estimate" : "Upcoming estimate";
  return { chord, next, status };
}
