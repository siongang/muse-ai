import {
  AudioEngine, EngineEvent, type StateEventPayload, type Session,
} from '../src/features/audio-engine/core';

type Source = 'midi' | 'recording';
type Note = { pitch: number; start: number; end: number; soundEnd: number };
type Performance = { duration: number; notes: Note[]; audioUrl?: string };
type Piano = {
  play(): Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  setSource(source: Source): void;
  setLoop(loop: { start: number; end: number }): void;
  dispose(): void;
};
type LegacyPiano = {
  demoMidi(): Uint8Array;
  parseMidi(bytes: Uint8Array, name: string): Performance;
  PianoTransport: new (
    performance: Performance,
    onTime: (time: number) => void,
    onPlaying: (playing: boolean) => void,
    onError: (message: string) => void,
  ) => Piano;
};

const audioSeconds = 8;
const sampleRate = 48000;
const resumePosition = 1.5;
const impulsePosition = 1.625;
const wrapCount = 100;
const loopStart = .32;
const loopEnd = .72;
const loopAttack = .38;
const withLoadedMedia = { start: 1.56, end: 1.70 };

function check(condition: boolean, reason: string): void {
  if (!condition) throw new Error(reason);
}

function impulseWav(level: number): string {
  const frames = audioSeconds * sampleRate;
  const bytes = new ArrayBuffer(44 + frames * 2);
  const view = new DataView(bytes);
  const writeString = (offset: number, value: string) => {
    for (const [index, char] of [...value].entries()) view.setUint8(offset + index, char.charCodeAt(0));
  };
  writeString(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true);
  writeString(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  writeString(36, 'data'); view.setUint32(40, frames * 2, true);
  view.setInt16(44 + Math.round(impulsePosition * sampleRate) * 2, Math.round(32767 * level), true);
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

function studioSession(ids: string[]): Session {
  return {
    tracks: ids.map((id, index) => ({
      id, gain: 1, pan: ids.length === 1 ? 0 : index === 0 ? -1 : 1, mute: false, solo: false,
      clips: [{ id: `clip-${id}`, assetId: id, start: 0, in: 0, duration: audioSeconds }],
    })),
    masterGain: 1,
  };
}

async function loadStudio(engine: AudioEngine, assets: Array<[string, string]>) {
  engine.loadSession(studioSession(assets.map(([id]) => id)));
  for (const [id, url] of assets) engine.addAsset({ id, url });
  await Promise.all(assets.map(([id]) => engine.preloadAsset(id)));
}

function observePiano(legacy: LegacyPiano, performance: Performance,
  onPosition?: (position: number, playing: boolean) => void) {
  let time = 0;
  let playing = false;
  const errors: string[] = [];
  const piano = new legacy.PianoTransport(performance, position => {
    time = position;
    onPosition?.(position, playing);
  }, active => { playing = active; }, message => { if (message) errors.push(message); });
  return { piano, read: () => ({ time, playing }), errors };
}

const delay = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms));

async function until(predicate: () => boolean, message: string): Promise<void> {
  const deadline = performance.now() + 2500;
  while (!predicate() && performance.now() < deadline) await delay(15);
  check(predicate(), message);
}

async function browserCommands(legacy: LegacyPiano, performance: Performance,
  recording: string, left: string, right: string) {
  const engine = new AudioEngine();
  const contextStates: AudioContext[] = [];
  const recordingElements: HTMLAudioElement[] = [];
  let oscillatorStarts = 0;
  const nativeContext = window.AudioContext;
  const nativeAudio = window.Audio;
  window.AudioContext = class extends nativeContext {
    constructor() { super(); contextStates.push(this); }
    override createOscillator(): OscillatorNode {
      const oscillator = super.createOscillator();
      const start = oscillator.start.bind(oscillator);
      oscillator.start = when => {
        start(when);
        oscillatorStarts++;
      };
      return oscillator;
    }
  };
  window.Audio = new Proxy(nativeAudio, {
    construct(Target, [source]) {
      const element = new Target(source);
      recordingElements.push(element);
      return element;
    },
  });
  const studioStates: boolean[] = [];
  let captureMidiPosition: ((position: number) => void) | undefined;
  const { piano, read, errors } = observePiano(legacy, { ...performance, audioUrl: recording }, (position, playing) => {
    if (playing) captureMidiPosition?.(position);
  });
  engine.on(EngineEvent.State, (state: StateEventPayload) => studioStates.push(state.isPlaying));
  try {
    await engine.init();
    await loadStudio(engine, [['recording', recording]]);
    piano.setSource('recording');
    await Promise.all([engine.play(), piano.play()]);
    await until(() => engine.getCurrentTime() > .08 && read().time > .08, 'Both recording clocks must advance');
    engine.pause();
    piano.pause();
    const paused = { studio: engine.getCurrentTime(), piano: read().time };
    await delay(50);
    check(engine.getCurrentTime() === paused.studio && read().time === paused.piano, 'Pause must freeze both clocks');
    engine.seek(resumePosition);
    piano.seek(resumePosition);
    const sought = { studio: engine.getCurrentTime(), piano: read().time };
    check(sought.studio === resumePosition && sought.piano === resumePosition, 'Paused seek must target the same source time');
    check(!engine.isPlaying() && !read().playing, 'Paused seek must stay paused');
    await Promise.all([engine.play(), piano.play()]);
    await until(() => engine.getCurrentTime() > resumePosition + .03 && read().time > resumePosition + .03,
      'Playback must advance from the new position');

    const playingSeekTarget = 1.6;
    engine.seek(playingSeekTarget);
    piano.seek(playingSeekTarget);
    await until(() => engine.isPlaying() && read().playing && engine.getCurrentTime() >= playingSeekTarget
      && read().time >= playingSeekTarget, 'Seeking during play must preserve play intent');
    const recordingElement = recordingElements[0];
    check(recordingElements.length === 1 && !recordingElement.paused,
      'Piano recording must be playing before the MIDI switch');
    const pianoBeforeSwitch = recordingElement.currentTime;
    const oscillatorStartsBeforeSwitch = oscillatorStarts;
    const switchRequestedAt = window.performance.now();
    const midiTimeUpdates: Array<{ position: number; elapsedSeconds: number }> = [];
    captureMidiPosition = position => {
      // The pause callback can still report the recording position with the old playing state.
      if (oscillatorStarts > oscillatorStartsBeforeSwitch && recordingElement.paused) {
        midiTimeUpdates.push({ position, elapsedSeconds: (window.performance.now() - switchRequestedAt) / 1000 });
      }
    };
    piano.setSource('midi');
    check(recordingElement.paused, 'Piano source switch must pause the recording element');
    await until(() => oscillatorStarts > oscillatorStartsBeforeSwitch,
      'Piano source switch must start a native MIDI oscillator');
    await until(() => midiTimeUpdates.length > 0, 'Piano must emit a fresh position after MIDI starts');
    const firstMidiPosition = midiTimeUpdates[0];
    // Allow a few animation frames and media clock quantization on either side of the retained position.
    const jitterSeconds = .05;
    const checkRetainedPosition = ({ position, elapsedSeconds }: typeof firstMidiPosition) => {
      const advanceSeconds = position - pianoBeforeSwitch;
      check(advanceSeconds >= -jitterSeconds && advanceSeconds <= elapsedSeconds + jitterSeconds,
        `Piano MIDI source switch must retain position (advanced ${advanceSeconds}s in ${elapsedSeconds}s)`);
    };
    checkRetainedPosition(firstMidiPosition);
    const getAdvancingUpdate = () => midiTimeUpdates.find(update => update.position > firstMidiPosition.position);
    await until(() => getAdvancingUpdate() !== undefined, 'Piano must emit a later advancing MIDI position');
    const advancingMidiPosition = getAdvancingUpdate()!;
    checkRetainedPosition(advancingMidiPosition);
    captureMidiPosition = undefined;
    check(recordingElement.paused && read().playing, 'Recording must stay paused during MIDI playback');
    const pianoSourceChange = {
      before: pianoBeforeSwitch, firstMidiPosition, advancingMidiPosition, playing: read().playing, jitterSeconds,
      recordingPaused: recordingElement.paused, oscillatorStarts: oscillatorStarts - oscillatorStartsBeforeSwitch,
    };

    await loadStudio(engine, [['left', left], ['right', right]]);
    check(!engine.isPlaying() && engine.getCurrentTime() === 0, 'Studio replacement must open paused at zero');
    const afterSourceChange = {
      studio: { position: engine.getCurrentTime(), playing: engine.isPlaying(), tracks: engine.getSession().tracks.length },
      piano: pianoSourceChange,
    };

    engine.dispose();
    piano.dispose();
    check(!engine.isPlaying() && !read().playing, 'Disposal must clear playing state');
    await until(() => contextStates.length === 2 && contextStates.every(context => context.state === 'closed'),
      'Both owned contexts must close');
    check(errors.length === 0, errors.join(', '));
    return { paused, sought, playingSeekTarget, afterSourceChange, studioStates, closedContexts: contextStates.length,
      sampleRates: contextStates.map(context => context.sampleRate) };
  } finally {
    // A failed assertion can occur after one player has already disposed.
    if (contextStates.some(context => context.state !== 'closed')) {
      engine.dispose();
      piano.dispose();
    }
    window.AudioContext = nativeContext;
    window.Audio = nativeAudio;
  }
}

async function offlineClock<T>(duration: number, measure: (
  advance: (seconds: number) => void, render: () => Promise<AudioBuffer>,
  oscillators: Array<{ pitch: number; start: number }>,
) => Promise<T>): Promise<T> {
  const output = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  let now = 0;
  let timerId = 0;
  const timers = new Map<number, { callback: () => void; at: number; every: number }>();
  const oscillators: Array<{ pitch: number; start: number }> = [];
  const native = {
    AudioContext: window.AudioContext, setTimeout: window.setTimeout, clearTimeout: window.clearTimeout,
    setInterval: window.setInterval, clearInterval: window.clearInterval,
    requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame,
  };
  class RenderContext extends EventTarget {
    state: AudioContextState = 'running';
    destination = output.destination;
    get currentTime() { return now; }
    createGain() { return output.createGain(); }
    createStereoPanner() { return output.createStereoPanner(); }
    createBufferSource() { return output.createBufferSource(); }
    createOscillator() {
      const oscillator = output.createOscillator();
      const start = oscillator.start.bind(oscillator);
      oscillator.start = when => {
        if (when !== undefined) {
          oscillators.push({ pitch: 69 + 12 * Math.log2(oscillator.frequency.value / 440), start: when });
        }
        start(when);
      };
      return oscillator;
    }
    decodeAudioData(bytes: ArrayBuffer) { return output.decodeAudioData(bytes); }
    async resume() { this.state = 'running'; }
    async close() { this.state = 'closed'; }
  }
  const schedule = (callback: TimerHandler, delayMs = 0, repeat = false): number => {
    if (typeof callback !== 'function') throw new Error('Only callback timers are expected');
    const id = ++timerId;
    const seconds = delayMs / 1000;
    timers.set(id, { callback: () => callback(), at: now + seconds, every: repeat ? seconds : 0 });
    return id;
  };
  Object.assign(window, {
    AudioContext: RenderContext,
    setTimeout: schedule,
    setInterval: (callback: TimerHandler, ms: number) => schedule(callback, ms, true),
    clearTimeout: (id: number) => timers.delete(id),
    clearInterval: (id: number) => timers.delete(id),
    requestAnimationFrame: (callback: FrameRequestCallback) => schedule(() => callback(now * 1000), 1000 / 60),
    cancelAnimationFrame: (id: number) => timers.delete(id),
  });
  const advance = (target: number) => {
    for (;;) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > target) break;
      const [id, timer] = next;
      now = timer.at;
      if (timer.every) timer.at += timer.every;
      else timers.delete(id);
      timer.callback();
    }
    now = target;
  };
  try {
    return await measure(advance, () => output.startRendering(), oscillators);
  } finally {
    Object.assign(window, native);
  }
}

function peaks(audio: AudioBuffer, start: number, end: number): number[] {
  const first = Math.max(0, Math.round(start * sampleRate));
  const last = Math.min(audio.length, Math.round(end * sampleRate));
  return Array.from({ length: audio.numberOfChannels }, (_, channel) => {
    const data = audio.getChannelData(channel);
    let peak = 0;
    for (let frame = first; frame < last; frame++) peak = Math.max(peak, Math.abs(data[frame]));
    return peak;
  });
}

async function renderStudio(left: string, right: string) {
  return offlineClock(.35, async (advance, render) => {
    const engine = new AudioEngine();
    try {
      await engine.init();
      await loadStudio(engine, [['left', left], ['right', right]]);
      engine.seek(resumePosition);
      check(await engine.play(), 'Studio playback should start');
      advance(.3);
      const audio = await render();
      const expectedFrame = Math.round((impulsePosition - resumePosition) * sampleRate);
      const frames = [0, 1].map(channel =>
        audio.getChannelData(channel).findIndex(value => Math.abs(value) > .1));
      check(frames.every(frame => Math.abs(frame - expectedFrame) <= 1), 'Both independently routed stems must attack together');
      return { expectedFrame, frames, peaks: peaks(audio, .12, .13), loops: 'unsupported', heldMidi: 'unsupported' };
    } finally {
      engine.dispose();
    }
  });
}

async function renderHeldNote(legacy: LegacyPiano, performance: Performance) {
  const held = performance.notes.find(note => note.pitch === 48 && note.start < resumePosition
    && note.end < resumePosition && note.soundEnd > resumePosition);
  check(Boolean(held), 'Authored MIDI must contain a note held only by CC64 at the seek target');
  return offlineClock(.2, async (advance, render, oscillators) => {
    const { piano } = observePiano(legacy, performance);
    try {
      piano.seek(resumePosition);
      await piano.play();
      advance(.15);
      const bassStarts = oscillators.filter(event => Math.abs(event.pitch - 48) < .01).map(event => event.start);
      check(bassStarts.length === 1 && Math.abs(bassStarts[0] - .035) < 1 / sampleRate,
        'Seeking into a pedaled note should reconstruct its fundamental at restart');
      const actualPeaks = peaks(await render(), .04, .07);
      check(actualPeaks.every(peak => peak > .01), 'Held-note restart must produce a non-silent offline render');
      return { pitch: 48, seekSeconds: resumePosition, keyEnd: held?.end, pedalEnd: held?.soundEnd,
        fundamentalStarts: bassStarts, peaks: actualPeaks };
    } finally {
      piano.dispose();
    }
  });
}

async function renderLoop(legacy: LegacyPiano, performance: Performance) {
  const period = loopEnd - loopStart;
  const totalSeconds = .035 + period * (wrapCount + 1);
  // The first authored melody note has a unique pitch in this isolated render.
  const note = performance.notes.find(note => note.pitch === 67 && Math.abs(note.start - loopAttack) < .001);
  check(Boolean(note), 'Authored loop needs an isolated attack');
  return offlineClock(totalSeconds, async (advance, render, oscillators) => {
    const { piano } = observePiano(legacy, { ...performance, notes: performance.notes.filter(n => n === note) });
    try {
      piano.setLoop({ start: loopStart, end: loopEnd });
      piano.seek(loopStart);
      await piano.play();
      advance(totalSeconds - .03);
      const audio = await render();
      const startAt = .035 + (note!.start - loopStart);
      const attacks = oscillators.filter(event => Math.abs(event.pitch - 67) < .01).map(event => event.start);
      const counted = Array<number>(wrapCount + 1).fill(0);
      const attackFrames: number[] = [];
      let unexpectedStarts = 0;
      let queuedPastRender = 0;
      for (const start of attacks) {
        if (start >= totalSeconds) { queuedPastRender++; continue; }
        const iteration = Math.round((start - startAt) / period);
        if (iteration < 0 || iteration >= counted.length) { unexpectedStarts++; continue; }
        counted[iteration]++;
      }
      let silentWetWindows = 0;
      let nonSilentDryWindows = 0;
      for (let iteration = 0; iteration <= wrapCount; iteration++) {
        const expected = startAt + iteration * period;
        const wet = peaks(audio, expected, expected + .024)[0];
        const dry = peaks(audio, expected - .02, expected - .004)[0];
        if (wet < .015) silentWetWindows++;
        if (dry > .001) nonSilentDryWindows++;
        const data = audio.getChannelData(0);
        const from = Math.round((expected - .003) * sampleRate);
        const until = Math.round((expected + .024) * sampleRate);
        for (let frame = from; frame < until; frame++) {
          if (Math.abs(data[frame]) > .003) { attackFrames.push(frame); break; }
        }
      }
      const missing = counted.filter(count => count === 0).length;
      const doubled = counted.filter(count => count > 1).length;
      // Characterization reports gaps; a loop failure is evidence rather than an assertion failure.
      const offsets = attackFrames.map((frame, index) => frame - Math.round((startAt + index * period) * sampleRate));
      return {
        mode: 'Offline MIDI with virtual 25 ms timer',
        wraps: wrapCount, expectedAttacks: wrapCount + 1, scheduledAttacks: attacks.length,
        missing, doubled, unexpectedStarts, queuedPastRender, silentWetWindows, nonSilentDryWindows,
        renderedAttacks: attackFrames.length,
        attackOffsetFrames: attackFrames.length === wrapCount + 1 ? [Math.min(...offsets), Math.max(...offsets)] : null,
      };
    } finally {
      piano.dispose();
    }
  });
}

async function captureRecordingLoop(legacy: LegacyPiano, performance: Performance, recording: string) {
  const context = new AudioContext({ sampleRate });
  const createAudio = window.Audio;
  const attackFrames: number[] = [];
  const wrapTimes: number[] = [];
  let collecting = false;
  const workletUrl = URL.createObjectURL(new Blob([`
    registerProcessor('characterization-attacks', class extends AudioWorkletProcessor {
      last = -Infinity;
      process(inputs) {
        const samples = inputs[0]?.[0] ?? [];
        for (let i = 0; i < samples.length; i++) {
          const frame = currentFrame + i;
          if (Math.abs(samples[i]) > .08 && frame - this.last > sampleRate * .008) {
            this.last = frame;
            this.port.postMessage(frame);
          }
        }
        return true;
      }
    });
  `], { type: 'application/javascript' }));
  let observed: ReturnType<typeof observePiano> | undefined;
  try {
    await context.resume();
    await context.audioWorklet.addModule(workletUrl);
    const capture = new AudioWorkletNode(context, 'characterization-attacks');
    capture.port.onmessage = event => attackFrames.push(event.data);
    capture.connect(context.destination);
    window.Audio = new Proxy(createAudio, {
      construct(Target, [source]) {
        const element = new Target(source);
        context.createMediaElementSource(element).connect(capture);
        element.addEventListener('seeking', () => {
          if (collecting) wrapTimes.push(context.currentTime);
        });
        return element;
      },
    });
    observed = observePiano(legacy, { ...performance, audioUrl: recording });
    observed.piano.setSource('recording');
    observed.piano.setLoop(withLoadedMedia);
    observed.piano.seek(withLoadedMedia.start);
    collecting = true;
    await observed.piano.play();
    // Initial seek plus 101 wraps delimit the first pass and next 100 passes.
    const deadline = window.performance.now() + 35000;
    while (wrapTimes.length < wrapCount + 2 && window.performance.now() < deadline) await delay(10);
    observed.piano.pause();
    collecting = false;
    await delay(50);
    check(wrapTimes.length >= wrapCount + 2, `Recording delivered only ${wrapTimes.length} seek events`);
    check(observed.errors.length === 0, observed.errors.join(', '));
    let missing = 0;
    let doubled = 0;
    let renderedAttacks = 0;
    for (let pass = 0; pass <= wrapCount; pass++) {
      const count = attackFrames.filter(frame => frame >= wrapTimes[pass] * context.sampleRate
        && frame < wrapTimes[pass + 1] * context.sampleRate).length;
      renderedAttacks += count;
      if (count === 0) missing++;
      if (count > 1) doubled++;
    }
    return {
      mode: 'Headless HTMLAudioElement plus an AudioWorklet capture',
      wraps: wrapCount, expectedAttacks: wrapCount + 1, renderedAttacks, missing, doubled,
      elapsedSeconds: wrapTimes[wrapCount + 1] - wrapTimes[0],
    };
  } finally {
    observed?.piano.dispose();
    window.Audio = createAudio;
    URL.revokeObjectURL(workletUrl);
    await context.close();
  }
}

export async function run(legacy: LegacyPiano) {
  const recording = impulseWav(.7);
  const left = impulseWav(.4);
  const right = impulseWav(.6);
  try {
    const performance = legacy.parseMidi(legacy.demoMidi(), 'Authored CC64 baseline');
    return {
      liveBrowserCommands: await browserCommands(legacy, performance, recording, left, right),
      offlineStudio: await renderStudio(left, right),
      offlinePianoHeld: await renderHeldNote(legacy, performance),
      offlinePianoLoop: await renderLoop(legacy, performance),
      livePianoRecordingLoop: await captureRecordingLoop(legacy, performance, recording),
      limits: ['Headless browser capture. No physical output, OS route changes, or p50/p95 latency.',
        'Recording attacks are counted between media-element seeking events. Hardware latency and seam silence were not measured.'],
    };
  } finally {
    [recording, left, right].forEach(URL.revokeObjectURL);
  }
}
