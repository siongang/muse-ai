const SAMPLE_RATE = 24000;
const OVERTONES = [.48, .28, .18, .1, .07, .045, .032, .022];
const MAX_AUDITION_PITCHES = 12;
const MAX_PIANO_SECONDS = 6;
const BUFFER_FADE_SECONDS = .11;
const RELEASE_SECONDS = .055;

function pianoDecaySeconds(pitch: number): number {
  return 1.2 + Math.max(0, 88 - pitch) / 53;
}

function renderPiano(
  context: BaseAudioContext, pitch: number, bright: boolean, length: number, sampleRate: number,
): AudioBuffer {
  const fundamental = 440 * 2 ** ((pitch - 69) / 12);
  const decayScale = pianoDecaySeconds(pitch);
  const buffer = context.createBuffer(1, length, sampleRate);
  const output = buffer.getChannelData(0);

  // Slight string stiffness and a second string give each note a changing spectrum.
  // Higher partials die out first, leaving the body of the note warm after the strike.
  OVERTONES.forEach((level, index) => {
    const partial = index + 1;
    const hz = fundamental * partial * Math.sqrt(1 + .00018 * (partial * partial - 1));
    if (hz >= sampleRate * .46) return;
    const phase = 2 * Math.PI * hz / sampleRate;
    const secondPhase = phase * (1 + Math.min(.0016, fundamental / 400000));
    const coefficient = 2 * Math.cos(phase);
    const secondCoefficient = 2 * Math.cos(secondPhase);
    let previous = 0;
    let current = Math.sin(phase);
    let secondPrevious = 0;
    let secondCurrent = Math.sin(secondPhase);
    let gain = level * (bright ? 1 : 1 / (1 + index * .37));
    // Extending a sample keeps the strike and its original decay rate.
    const decay = Math.exp(-(4 + index * 1.85) / (decayScale * sampleRate));
    for (let i = 0; i < output.length; i++) {
      output[i] += gain * (.76 * current + .24 * secondCurrent);
      const next = coefficient * current - previous;
      previous = current;
      current = next;
      const secondNext = secondCoefficient * secondCurrent - secondPrevious;
      secondPrevious = secondCurrent;
      secondCurrent = secondNext;
      gain *= decay;
    }
  });

  // The felt hammer adds a short, low-passed transient.
  let noise = 0;
  let seed = 1009 + pitch;
  const attackFrames = sampleRate * .003;
  for (let i = 0; i < output.length; i++) {
    if (i < sampleRate * .028) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      noise += .32 * (seed / 2147483648 - 1 - noise);
      output[i] += noise * (bright ? .10 : .045) * Math.exp(-i / (sampleRate * .004));
    }
    const attack = Math.min(1, i / attackFrames);
    const tail = Math.min(1, (output.length - i - 1) / (sampleRate * BUFFER_FADE_SECONDS));
    output[i] *= attack * tail * .27;
  }
  return buffer;
}

export function pianoBank(context: BaseAudioContext) {
  const buffers = new Map<number, AudioBuffer>();
  return {
    get(pitch: number, bright: boolean, held = 0): AudioBuffer {
      const key = pitch * 2 + Number(bright);
      const sampleRate = pitch >= 121 ? 32000 : SAMPLE_RATE;
      const originalLength = Math.round(pianoDecaySeconds(pitch) * sampleRate);
      // Keep one sample per pitch and tone color. Past this limit the longest
      // bass envelope has already decayed by about 73 dB from its strike.
      const needed = Math.min(MAX_PIANO_SECONDS, held + RELEASE_SECONDS + BUFFER_FADE_SECONDS);
      const frames = Math.max(originalLength, Math.ceil(needed * sampleRate));
      let buffer = buffers.get(key);
      if (!buffer || buffer.length < frames) {
        buffer = renderPiano(context, pitch, bright, frames, sampleRate);
        buffers.set(key, buffer);
      }
      return buffer;
    },
  };
}

export type PianoBank = ReturnType<typeof pianoBank>;

/** Retain a short ring after release and cut at a zero crossing to avoid a hard edge. */
export function pianoClipDuration(buffer: AudioBuffer, held: number, available: number): number {
  const end = Math.min(buffer.duration, held + RELEASE_SECONDS, available);
  if (end <= held || end >= buffer.duration) return end;
  const data = buffer.getChannelData(0);
  const target = Math.floor(end * buffer.sampleRate);
  const limit = Math.ceil(held * buffer.sampleRate);
  for (let i = target; i > limit; i--) {
    if (data[i] === 0) return i / buffer.sampleRate;
    const before = data[i - 1];
    const after = data[i];
    if ((after >= 0) !== (before >= 0)) {
      const fraction = Math.abs(before) / (Math.abs(before) + Math.abs(after));
      return (i - 1 + fraction) / buffer.sampleRate;
    }
  }
  return end;
}

export function createAudition(context: AudioContext, bank: PianoBank) {
  const output = context.createGain();
  output.connect(context.destination);
  const voices = new Map<AudioBufferSourceNode, GainNode>();
  const stop = () => {
    for (const [source, envelope] of voices) {
      source.onended = null;
      source.stop();
      source.disconnect();
      envelope.disconnect();
    }
    voices.clear();
  };
  return {
    setVolume(volume: number) {
      output.gain.setTargetAtTime(volume, context.currentTime, .008);
    },
    play(pitches: readonly number[]) {
      stop();
      const voicing = [...new Set(pitches)]
        .filter(pitch => Number.isInteger(pitch) && pitch >= 0 && pitch <= 127)
        .slice(0, MAX_AUDITION_PITCHES);
      const when = context.currentTime + .01;
      for (const pitch of voicing) {
        const source = context.createBufferSource();
        const envelope = context.createGain();
        source.buffer = bank.get(pitch, false);
        source.connect(envelope);
        envelope.connect(output);
        envelope.gain.setValueAtTime(.68 / Math.sqrt(Math.max(1, voicing.length / 3)), when);
        envelope.gain.setTargetAtTime(0, when + .44, .085);
        source.onended = () => {
          voices.delete(source);
          source.disconnect();
          envelope.disconnect();
        };
        source.start(when);
        source.stop(when + .85);
        voices.set(source, envelope);
      }
    },
    stop,
    dispose() {
      stop();
      output.disconnect();
    },
  };
}
