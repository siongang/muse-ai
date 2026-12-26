export type Note = {
  id: string;
  pitch: number;
  start: number;
  end: number;
  soundEnd: number;
  velocity: number;
};

export type MidiTempoChange = {
  time: number;
  microsecondsPerQuarter: number;
};

export type PhraseRange = { start: number; end: number };

export type Song = {
  id: string;
  title: string;
  kind: "midi" | "audio" | "example";
  duration: number;
  notes: Note[];
  bpm?: number;
  barStarts?: readonly number[];
  tempoMap?: MidiTempoChange[];
  audio?: ArrayBuffer;
  audioUrl?: string;
  midiUrl?: string;
  recording?: { projectId: string; sourceId: string };
  artifacts?: {
    projectId: string;
    sourceId: string;
    jobId: string;
    noteEventsId: string;
    midiId: string;
  };
};

type KeyNote = Omit<Note, "soundEnd">;
export type Pedal = { time: number; value: number };

export function applyPedal(notes: KeyNote[], pedal: Pedal[], duration: number): Note[] {
  const ordered = [...notes].sort((a, b) => a.start - b.start);
  const changes = [...pedal].sort((a, b) => a.time - b.time);
  const releaseTimes = new Array<number>(changes.length);
  let nextRelease = duration;
  for (let index = changes.length - 1; index >= 0; index--) {
    if (changes[index].value < 64) nextRelease = changes[index].time;
    releaseTimes[index] = nextRelease;
  }

  const nextOnsets = new Map<number, number>();
  const result = new Array<Note>(ordered.length);
  for (let index = ordered.length - 1; index >= 0; index--) {
    const note = ordered[index];
    // Find the pedal state at key release, then cap its tail at a same-pitch attack.
    let low = 0;
    let high = changes.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (changes[middle].time <= note.end) low = middle + 1;
      else high = middle;
    }
    const pedalDown = low > 0 && changes[low - 1].value >= 64;
    const heldUntil = pedalDown ? releaseTimes[low - 1] : note.end;
    const soundEnd = Math.max(note.end, Math.min(heldUntil, nextOnsets.get(note.pitch) ?? duration));
    nextOnsets.set(note.pitch, note.start);
    result[index] = { ...note, soundEnd };
  }
  return result;
}
