import { applyPedal, type Note, type Pedal, type Song } from "@/session/song";

export const MAX_MIDI_BYTES = 4 * 1024 * 1024;
export const MAX_STUDY_NOTES = 25_000;
export const MAX_STUDY_DURATION = 30 * 60;

const MAX_EVENT_COUNT = 200_000;
const DEFAULT_TEMPO = 500_000;
const INVALID_MIDI = "The MIDI file is incomplete or invalid.";

class MidiReader {
  private position = 0;

  constructor(private readonly bytes: Uint8Array) {}

  get done() {
    return this.position === this.bytes.length;
  }

  byte() {
    if (this.done) throw new Error(INVALID_MIDI);
    return this.bytes[this.position++];
  }

  number(length: number) {
    let result = 0;
    for (let index = 0; index < length; index++) result = result * 256 + this.byte();
    return result;
  }

  variableLength() {
    let value = 0;
    for (let index = 0; index < 4; index++) {
      const next = this.byte();
      value = value * 128 + (next & 0x7f);
      if (next < 0x80) return value;
    }
    throw new Error(INVALID_MIDI);
  }

  take(length: number) {
    const end = this.position + length;
    if (end > this.bytes.length) throw new Error(INVALID_MIDI);
    const result = this.bytes.subarray(this.position, end);
    this.position = end;
    return result;
  }

  chunk(tag: number) {
    if (this.number(4) !== tag) throw new Error(INVALID_MIDI);
    return new MidiReader(this.take(this.number(4)));
  }
}

type TempoChange = { tick: number; tempo: number };
type MeterChange = { tick: number; numerator: number; exponent: number };
type PressedNote = Omit<Note, "end" | "soundEnd">;
type TrackNote = Omit<Note, "soundEnd">;
type Channel = { notes: TrackNote[]; pedal: Pedal[] };

type MidiTimeline = {
  channels: Map<number, Channel>;
  tempos: TempoChange[];
  meters: MeterChange[];
  meterValid: boolean;
  events: number;
  noteOns: number;
};

function readTrack(track: MidiReader, timeline: MidiTimeline) {
  const pressed = new Map<number, PressedNote[]>();
  let tick = 0;
  let runningStatus = 0;
  let port = 0;
  while (!track.done) {
    if (++timeline.events > MAX_EVENT_COUNT) throw new Error("This MIDI file has too many events to study.");
    tick += track.variableLength();
    const first = track.byte();
    const status = first < 0x80 ? runningStatus : first;
    if (status === 0xff) {
      runningStatus = 0;
      const kind = track.byte();
      const payload = new MidiReader(track.take(track.variableLength()));
      if (kind === 0x2f) {
        if (!payload.done || !track.done) throw new Error(INVALID_MIDI);
        for (const [key, keys] of pressed) {
          const channel = timeline.channels.get(key >> 7)!;
          channel.notes.push(...keys.filter(note => note.start < tick).map(note => ({ ...note, end: tick })));
        }
        return tick;
      }
      if (kind === 0x51) {
        const tempo = payload.number(3);
        if (tempo === 0 || !payload.done) throw new Error(INVALID_MIDI);
        timeline.tempos.push({ tick, tempo });
      }
      if (kind === 0x58) {
        const numerator = payload.byte();
        const exponent = payload.byte();
        if (payload.done) timeline.meterValid = false;
        else {
          payload.byte(); // MIDI clocks per metronome click
          const thirtySecondsPerQuarter = payload.done ? 0 : payload.byte();
          timeline.meterValid &&= payload.done && numerator > 0 && exponent <= 7 && thirtySecondsPerQuarter === 8;
        }
        timeline.meters.push({ tick, numerator, exponent });
      }
      if (kind === 0x21) {
        port = payload.byte();
        if (!payload.done) throw new Error(INVALID_MIDI);
      }
      continue;
    }
    if (status === 0xf0 || status === 0xf7) {
      runningStatus = 0;
      track.take(track.variableLength());
      continue;
    }
    if (status < 0x80 || status >= 0xf0) throw new Error(INVALID_MIDI);
    runningStatus = status;
    const operation = status >> 4;
    const channelNumber = status & 0x0f;
    const a = first < 0x80 ? first : track.byte();
    const b = operation === 0xc || operation === 0xd ? 0 : track.byte();
    if (a > 127 || b > 127) throw new Error(INVALID_MIDI);
    if (channelNumber === 9 || (operation !== 8 && operation !== 9 && !(operation === 0xb && a === 64))) continue;

    const channelKey = port * 16 + channelNumber;
    let channel = timeline.channels.get(channelKey);
    if (!channel) {
      channel = { notes: [], pedal: [] };
      timeline.channels.set(channelKey, channel);
    }
    if (operation === 0xb) {
      channel.pedal.push({ time: tick, value: b });
      continue;
    }
    const key = channelKey * 128 + a;
    if (operation === 9 && b > 0) {
      if (++timeline.noteOns > MAX_STUDY_NOTES) throw new Error("This MIDI file has too many notes to study.");
      const note = { id: `midi-note-${timeline.noteOns}`, pitch: a, start: tick, velocity: b };
      const keys = pressed.get(key);
      if (keys) keys.push(note);
      else pressed.set(key, [note]);
    } else {
      const keys = pressed.get(key);
      const note = keys?.shift();
      if (note && note.start < tick) channel.notes.push({ ...note, end: tick });
      if (keys?.length === 0) pressed.delete(key);
    }
  }
  throw new Error(INVALID_MIDI);
}

function midiClock(division: number, tempos: TempoChange[]) {
  if (division & 0x8000) {
    const frames = 256 - (division >> 8);
    const ticksPerFrame = division & 0xff;
    if (![24, 25, 29, 30].includes(frames) || !ticksPerFrame) throw new Error(INVALID_MIDI);
    const ticksPerSecond = (frames === 29 ? 30000 / 1001 : frames) * ticksPerFrame;
    return { seconds: (tick: number) => tick / ticksPerSecond };
  }
  if (division === 0) throw new Error(INVALID_MIDI);
  const hasInitialTempo = tempos.some(change => change.tick === 0);
  const segments = [{ tick: 0, seconds: 0, tempo: DEFAULT_TEMPO }];
  const elapsed = (ticks: number, tempo: number) => ticks * tempo / (division * 1_000_000);
  for (const { tick, tempo } of tempos) {
    const previous = segments[segments.length - 1];
    if (tick === previous.tick) previous.tempo = tempo;
    else if (tempo !== previous.tempo) {
      segments.push({ tick, tempo, seconds: previous.seconds + elapsed(tick - previous.tick, previous.tempo) });
    }
  }
  return {
    bpm: hasInitialTempo && segments.length === 1 ? 60_000_000 / segments[0].tempo : undefined,
    seconds(tick: number) {
      let low = 0;
      let high = segments.length;
      while (low + 1 < high) {
        const middle = (low + high) >>> 1;
        if (segments[middle].tick <= tick) low = middle;
        else high = middle;
      }
      const segment = segments[low];
      return segment.seconds + elapsed(tick - segment.tick, segment.tempo);
    },
  };
}

function midiBars(division: number, timeline: MidiTimeline, end: number, seconds: (tick: number) => number) {
  if ((division & 0x8000) || !timeline.meterValid || timeline.tempos[0]?.tick !== 0) return;
  if (timeline.tempos.some(({ tick, tempo }, i, all) => all[i - 1]?.tick === tick && all[i - 1].tempo !== tempo)) return;

  const meters = timeline.meters.sort((a, b) => a.tick - b.tick);
  if (meters[0]?.tick !== 0) return;
  const unique = meters.filter((meter, i) => {
    const prior = meters[i - 1];
    return !prior || prior.numerator !== meter.numerator || prior.exponent !== meter.exponent;
  });
  const starts: number[] = [];
  for (const [i, { tick, numerator, exponent }] of unique.entries()) {
    const ticksPerBar = division * 4 * numerator / 2 ** exponent;
    const next = unique[i + 1]?.tick;
    // A mid-bar change could be a pickup or an edit. MIDI supplies no bar phase here.
    if (ticksPerBar < 1 || (next !== undefined && (next === tick || (next - tick) % ticksPerBar !== 0))) return;
    for (let marker = tick; marker < Math.min(end, next ?? end); marker += ticksPerBar) {
      if (starts.length >= 4096) return;
      starts.push(seconds(marker));
    }
  }
  return starts.length ? starts : undefined;
}

export function hasMidiHeader(bytes: ArrayBuffer) {
  return bytes.byteLength >= 4 && new DataView(bytes).getUint32(0) === 0x4d546864;
}

export function parseMidiSong(bytes: ArrayBuffer, title: string, id: string): Song {
  if (bytes.byteLength > MAX_MIDI_BYTES) throw new Error("Choose a MIDI file up to 4 MB.");
  const file = new MidiReader(new Uint8Array(bytes));
  const header = file.chunk(0x4d546864); // MThd
  const format = header.number(2);
  const trackCount = header.number(2);
  const division = header.number(2);
  if (format === 2) throw new Error("This MIDI file contains separate sequences. Export it as MIDI format 0 or 1.");
  if (format > 1 || trackCount < 1 || (format === 0 && trackCount !== 1)) throw new Error(INVALID_MIDI);

  const timeline: MidiTimeline = {
    channels: new Map(), tempos: [], meters: [], meterValid: true, events: 0, noteOns: 0,
  };
  let durationTicks = 0;
  for (let index = 0; index < trackCount; index++) {
    durationTicks = Math.max(durationTicks, readTrack(file.chunk(0x4d54726b), timeline)); // MTrk
  }
  if (!file.done) throw new Error(INVALID_MIDI);
  const authoredTempos = timeline.tempos.sort((a, b) => a.tick - b.tick);
  const { seconds, bpm } = midiClock(division, authoredTempos);
  const duration = seconds(durationTicks);
  if (duration > MAX_STUDY_DURATION) throw new Error("Choose a MIDI file up to 30 minutes long.");

  const notes = Array.from(timeline.channels.values()).flatMap(channel => {
    return applyPedal(channel.notes, channel.pedal, durationTicks).map(note => ({
      ...note, start: seconds(note.start), end: seconds(note.end), soundEnd: seconds(note.soundEnd),
    }));
  });
  if (notes.length === 0) throw new Error("No pitched notes were found in this MIDI file.");
  return {
    id, title, kind: "midi", duration, bpm: timeline.meters.some(m => m.tick === 0) && timeline.meters.every(m => m.numerator === 4 && m.exponent === 2) ? bpm : undefined,
    barStarts: midiBars(division, timeline, durationTicks, seconds),
    notes: notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch),
    tempoMap: authoredTempos.length ? authoredTempos.map(({ tick, tempo }) => ({
      time: seconds(tick),
      microsecondsPerQuarter: tempo,
    })) : undefined,
  };
}
