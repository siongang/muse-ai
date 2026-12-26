import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { AcousticPianoBank } from '../../src/features/audio-engine/adapters/acoustic-piano';
import { pianoBank } from '../../src/features/study/piano-sound';
import { prepareStudySource } from '../../src/features/study/player-source';
import type { Song } from '../../src/session/song';
import { StudyPlayer } from '../../src/features/study/study-player';

const midi: Song = {
  id: 'midi', title: 'Test MIDI', kind: 'midi', duration: 2,
  notes: [{ id: 'piano', pitch: 60, start: 0, end: 1.4, soundEnd: 1.7, velocity: 90 }],
};
const recording: Song = {
  id: 'recording', title: 'Test recording', kind: 'audio', duration: 2,
  audio: new ArrayBuffer(15), notes: midi.notes,
};
const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));

function waitForStart(player: StudyPlayer): Promise<void> {
  if (!player.getSnapshot().starting) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      unsubscribe();
      reject(new Error('Playback start did not settle'));
    }, 2_000);
    const unsubscribe = player.subscribe(() => {
      if (player.getSnapshot().starting) return;
      clearTimeout(timeout);
      unsubscribe();
      resolve();
    });
  });
}

function buffer(numberOfChannels: number, length: number, sampleRate: number): AudioBuffer {
  const samples = new Float32Array(length);
  return { numberOfChannels, sampleRate, length, duration: length / sampleRate, getChannelData: () => samples } as unknown as AudioBuffer;
}

function fixture(
  t: TestContext, song: Song, state: AudioContextState = 'running',
  loadAcoustic?: (context: BaseAudioContext, signal: AbortSignal) => Promise<AcousticPianoBank>,
) {
  let resume!: () => void;
  const suspended = new Promise<void>(done => { resume = done; });
  const interval = t.mock.fn<() => void>();
  const original = buffer(1, 96000, 48000);
  type GainTarget = { gain: { value: number } };
  const plays: { clip: AudioBuffer | null; offset: number | undefined; route?: GainTarget }[] = [];
  const gain = () => {
    let destination: GainTarget | undefined;
    return {
      gain: { value: 1, setTargetAtTime() {}, setValueAtTime() {} },
      pan: { value: 0 },
      connect(to: GainTarget) { destination = to; },
      disconnect() {},
      destination: () => destination,
    };
  };
  const fake = Object.assign(new EventTarget(), {
    state, currentTime: 0, sampleRate: 48000, destination: {},
    resume: async () => { await suspended; fake.state = 'running'; },
    close: t.mock.fn(async () => { fake.state = 'closed'; }),
    createBuffer: buffer,
    decodeAudioData: t.mock.fn(async (bytes: ArrayBuffer) => {
      if (!bytes.byteLength) throw new Error('No source bytes');
      return original;
    }),
    createGain: gain,
    createStereoPanner: gain,
    createBufferSource: () => ({
      ...gain(), buffer: null as AudioBuffer | null, onended: null,
      start(_time: number, offset?: number) {
        plays.push({ clip: this.buffer, offset, route: this.destination() });
      },
      stop() {},
    }),
  });
  t.mock.method(console, 'log', () => {});
  let frame: (() => void) | undefined;
  const globals = {
    window: {
      setTimeout: () => 1, clearTimeout() {}, setInterval(callback: () => void) {
        interval.mock.mockImplementation(callback);
        return 1;
      },
    },
    OfflineAudioContext: function () { return fake; },
    requestAnimationFrame: (callback: () => void) => { frame = callback; return 1; },
    cancelAnimationFrame: () => { frame = undefined; },
  };
  const player = new StudyPlayer(song, () => fake as unknown as AudioContext, loadAcoustic);
  t.after(() => player.dispose());
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  return { player, fake, original, resume, plays, tick: () => { if (frame) frame(); else interval(); } };
}

test('measures audio without notes before Play and reuses its decoded buffer', async t => {
  const { player, fake, original, plays } = fixture(t, { ...recording, notes: [] });
  original.getChannelData(0)[96] = .625;
  const pending = player.prepareWaveform();
  assert.equal(player.getSnapshot().waveform?.state, 'loading');
  await pending;
  const waveform = player.getSnapshot().waveform;
  assert.ok(waveform?.state === 'ready');
  assert.ok(waveform.peaks.includes(.625));
  assert.equal(plays.length, 0);
  player.toggle();
  await waitForStart(player);
  assert.equal(plays[0].clip, original);
  assert.equal(fake.decodeAudioData.mock.calls.length, 1);
});

test('shares an in-flight recording download with Play and source switches', async t => {
  const { player, fake } = fixture(t, { ...recording, audio: undefined, audioUrl: '/api/recording.wav' });
  let release!: (response: Response) => void;
  const response = new Promise<Response>(resolve => { release = resolve; });
  const fetchAudio = t.mock.method(globalThis, 'fetch', () => response);
  const pending = player.prepareWaveform();
  player.toggle();
  await nextTurn();
  assert.equal(fetchAudio.mock.calls.length, 1);
  player.setSource('midi');
  release(new Response(new ArrayBuffer(44)));
  await Promise.all([pending, waitForStart(player)]);
  assert.equal(player.getSnapshot().source, 'midi');
  assert.equal(player.getSnapshot().waveform?.state, 'ready');
  player.setSource('recording');
  assert.equal(player.getSnapshot().playing, true);
  assert.equal(fake.decodeAudioData.mock.calls.length, 1);
});

test('recovers a failed waveform decode when Play retries the recording', async t => {
  const { player, fake } = fixture(t, recording);
  fake.decodeAudioData.mock.mockImplementationOnce(async () => { throw new Error('Transient decode error'); });
  await player.prepareWaveform();
  assert.equal(player.getSnapshot().waveform?.state, 'unavailable');
  assert.equal(player.getSnapshot().error, null);
  player.toggle();
  await waitForStart(player);
  await nextTurn();
  assert.equal(player.getSnapshot().playing, true);
  assert.equal(player.getSnapshot().waveform?.state, 'ready');
  assert.equal(fake.decodeAudioData.mock.calls.length, 2);
});

test('keeps a decoded recording playable when waveform measurement fails', async t => {
  const { player, fake, original, plays } = fixture(t, recording);
  t.mock.method(original, 'getChannelData', () => { throw new Error('No sample access'); });
  await player.prepareWaveform();
  assert.equal(player.getSnapshot().waveform?.state, 'unavailable');
  player.toggle();
  await waitForStart(player);
  assert.equal(player.getSnapshot().error, null);
  assert.equal(plays[0].clip, original);
  assert.equal(fake.decodeAudioData.mock.calls.length, 1);
});

test('skips a waveform request for a session disposed during mount', async t => {
  const { player, fake } = fixture(t, recording);
  const pending = player.prepareWaveform();
  player.dispose();
  await pending;
  assert.equal(fake.decodeAudioData.mock.calls.length, 0);
});

test('seeks while starting, plays the original buffer, and completes at the source duration', async t => {
  const { player, fake, resume, plays, original, tick } = fixture(t, recording, 'suspended');
  player.toggle();
  assert.equal(player.getSnapshot().starting, true);
  player.seek(.9);
  resume();
  await waitForStart(player);
  assert.equal(player.getSnapshot().playing, true);
  assert.equal(player.getSnapshot().position, .9);
  assert.equal(fake.decodeAudioData.mock.calls.length, 1);
  assert.notEqual(fake.decodeAudioData.mock.calls[0].arguments[0], recording.audio);
  assert.deepEqual(plays.filter(play => play.clip === original).map(({ offset }) => offset), [.9]);

  fake.currentTime = 1.4;
  tick();
  assert.equal(player.getSnapshot().playing, false);
  assert.equal(player.getSnapshot().position, 2);
  player.toggle();
  await waitForStart(player);
  assert.equal(player.getSnapshot().playing, true);
  assert.equal(player.getSnapshot().position, 0);
});

test('cancels starting playback after pause and leaves paused audition at the seek position', async t => {
  const { player, resume, plays, fake } = fixture(t, midi, 'suspended');
  player.toggle();
  player.pause();
  player.seek(.7);
  player.audition([60, 64, 67]);
  resume();
  await nextTurn();
  assert.equal(plays.length, 3);
  assert.ok(plays.every(play => play.offset === undefined));
  assert.equal(fake.decodeAudioData.mock.calls.length, 0);
  assert.equal(player.getSnapshot().starting, false);
  assert.equal(player.getSnapshot().playing, false);
  assert.equal(player.getSnapshot().position, .7);
});

test('previews a piano key while the song continues playing', async t => {
  const { player, fake, tick, plays } = fixture(t, midi);
  player.toggle();
  await waitForStart(player);
  fake.currentTime = .5;
  tick();
  const before = plays.length;
  player.audition([60]);
  await nextTurn();
  assert.equal(plays.length, before + 1);
  fake.currentTime = .75;
  tick();
  assert.equal(player.getSnapshot().playing, true);
  assert.equal(player.getSnapshot().position, .75);
});

test('editing the inactive marker leaves playback and the live recording alone', async t => {
  const { player, fake, tick, plays } = fixture(t, recording);
  player.seek(.7);
  player.setPhrase({ start: .1, end: .15 });
  assert.deepEqual(player.getSnapshot().phrase, { start: .1, end: .15 });
  player.setPhrase({ start: .1, end: .149 });
  player.setPhrase({ start: 1.2, end: 2.1 });
  player.setPhrase({ start: NaN, end: 1 });
  assert.deepEqual(player.getSnapshot().phrase, { start: .1, end: .15 });
  assert.equal(player.getSnapshot().position, .7);
  player.toggle();
  await waitForStart(player);
  const count = plays.length;
  player.setPhrase({ start: 1, end: 1.3 });
  fake.currentTime = .8;
  tick();
  assert.equal(player.getSnapshot().position, 1.5);
  assert.equal(player.getSnapshot().loop, false);
  assert.equal(plays.length, count);
});

test('arming a marker outside the cursor cues its start, retaining manual seeks while paused', async t => {
  const { player, fake, tick } = fixture(t, midi);
  player.setPhrase({ start: .5, end: 1 });
  player.toggleLoop();
  assert.equal(player.getSnapshot().position, .5);
  assert.equal(player.getSnapshot().playing, false);
  player.seek(.8);
  player.toggle();
  await waitForStart(player);
  assert.equal(player.getSnapshot().position, .8);
  fake.currentTime = .3;
  tick();
  assert.ok(Math.abs(player.getSnapshot().position - .6) < .001);
  player.pause();
  player.seek(1.4);
  assert.equal(player.getSnapshot().position, 1.4);
  player.toggleLoop();
  assert.equal(player.getSnapshot().position, 1.4);
  assert.deepEqual(player.getSnapshot().phrase, { start: .5, end: 1 });
  player.toggleLoop();
  assert.equal(player.getSnapshot().position, .5);
  player.setPhrase({ start: .9, end: 1.2 });
  assert.equal(player.getSnapshot().position, .5);
  player.toggle();
  await waitForStart(player);
  assert.equal(player.getSnapshot().position, .9);
});

test('arming during a pending first play uses the latest marker and reconstructs held notes', async t => {
  const { player, resume, plays, original } = fixture(t, recording, 'suspended');
  player.toggle();
  player.setPhrase({ start: .2, end: .9 });
  player.toggleLoop();
  player.setPhrase({ start: .5, end: 1.2 });
  resume();
  await waitForStart(player);
  assert.equal(player.getSnapshot().position, .5);
  assert.ok(plays.some(play => play.clip === original && play.offset === .5));
  assert.ok(plays.some(play => play.clip !== original && play.offset === .5));
});

test('moving either loop endpoint while playing adopts the new bounds on the shared clock', async t => {
  const { player, fake, tick, plays, original } = fixture(t, recording);
  player.setPhrase({ start: .25, end: 1.5 });
  player.toggle();
  await waitForStart(player);
  fake.currentTime = .5;
  tick();
  player.toggleLoop();
  await waitForStart(player);
  assert.equal(player.getSnapshot().position, .5);
  player.setPhrase({ start: .25, end: .75 });
  await waitForStart(player);
  fake.currentTime = .9;
  tick();
  assert.ok(Math.abs(player.getSnapshot().position - .4) < .001);
  player.setPhrase({ start: .55, end: .75 });
  await waitForStart(player);
  assert.equal(player.getSnapshot().position, .55);
  assert.equal(plays.filter(play => play.clip === original).at(-1)?.offset, .55);
  player.setSource('midi');
  fake.currentTime = 1.15;
  tick();
  assert.ok(Math.abs(player.getSnapshot().position - .6) < .001);
  player.toggleLoop();
  await waitForStart(player);
  fake.currentTime = 1.55;
  tick();
  assert.ok(Math.abs(player.getSnapshot().position - 1) < .001);
  assert.deepEqual(player.getSnapshot().phrase, { start: .55, end: .75 });
  assert.equal(player.getSnapshot().playing, true);
});

test('keeps the live position when arming a whole-song loop', async t => {
  const { player, fake, tick } = fixture(t, midi);
  player.toggle();
  await waitForStart(player);
  fake.currentTime = 1;
  tick();
  player.toggleLoop();
  await waitForStart(player);
  assert.equal(player.getSnapshot().position, 1);
  fake.currentTime = 2.3;
  tick();
  assert.equal(player.getSnapshot().playing, true);
  assert.ok(Math.abs(player.getSnapshot().position - .3) < .001);
});

test('disposal closes the context and fences an unfinished start', async t => {
  const { player, fake, resume, plays } = fixture(t, midi, 'suspended');
  player.toggle();
  player.dispose();
  resume();
  await nextTurn();
  assert.equal(fake.close.mock.calls.length, 1);
  assert.equal(plays.length, 0);
});

test('piano preparation reuses a dynamic sample bank regardless of note count', async () => {
  const context = { sampleRate: 48000, createBuffer: buffer } as unknown as BaseAudioContext;
  const bank = pianoBank(context);
  const song: Song = {
    ...midi, duration: 120, notes: Array.from({ length: 1200 }, (_, i) => ({
      id: String(i), pitch: 60, start: i / 10, end: i / 10 + .07, soundEnd: i / 10 + .08,
      velocity: i % 2 ? 100 : 40,
    })),
  };
  const prepared = await prepareStudySource(song, context, bank, new AbortController().signal);
  const layers = prepared.session.tracks.filter(track => track.kind === 'midi');
  assert.deepEqual(layers.map(track => track.clips.length), [600, 600]);
  assert.ok(layers[0].gain < layers[1].gain);
  assert.equal(new Set(prepared.buffers.values()).size, 3);
  assert.equal(layers[0].clips[0].start, 0);
  assert.ok(layers[0].clips[0].duration >= .08);
  assert.ok(layers[0].clips[0].duration <= .135);
  const audio = bank.get(60, true).getChannelData(0);
  assert.equal(audio[0], 0);
  assert.ok(Math.max(...audio.slice(0, 1000)) > .08);
  assert.ok(Math.max(...audio.slice(-1000)) < .005);
});

test('falls back to the scoped canonical recording if original decoding fails', async t => {
  const { player, fake, original, plays } = fixture(t, { ...recording, audioUrl: '/api/recording.wav' });
  fake.decodeAudioData.mock.mockImplementationOnce(async () => { throw new Error('Unsupported original format'); });
  const fetchAudio = t.mock.method(globalThis, 'fetch', async () => new Response(new ArrayBuffer(44)));
  player.toggle();
  await waitForStart(player);
  assert.equal(player.getSnapshot().playing, true);
  assert.equal(fetchAudio.mock.calls[0].arguments[0], '/api/recording.wav');
  assert.equal(plays[0].clip, original);
  assert.equal(fake.decodeAudioData.mock.calls.length, 2);
});

test('switches recording and transcribed piano on a single running loop', async t => {
  const { player, fake, tick, plays, original } = fixture(t, recording);
  player.toggleLoop();
  player.toggle();
  await waitForStart(player);
  fake.currentTime = .4;
  tick();

  const recordingVoice = plays.find(play => play.clip === original);
  const pianoVoice = plays.find(play => play.clip !== original);
  assert.equal(player.getSnapshot().source, 'recording');
  assert.equal(recordingVoice?.route?.gain.value, 1);
  assert.equal(pianoVoice?.route?.gain.value, 0);
  const scheduledCount = plays.length;
  player.setSource('midi');
  assert.equal(player.getSnapshot().source, 'midi');
  assert.equal(player.getSnapshot().position, .4);
  assert.equal(player.getSnapshot().playing, true);
  assert.equal(player.getSnapshot().loop, true);
  assert.equal(recordingVoice?.route?.gain.value, 0);
  assert.ok((pianoVoice?.route?.gain.value ?? 0) > 0);
  assert.equal(plays.length, scheduledCount);

  player.setSource('recording');
  assert.equal(recordingVoice?.route?.gain.value, 1);
  assert.equal(pianoVoice?.route?.gain.value, 0);
});

test('auditions an exact selected phrase on the study clock', async t => {
  const { player, fake, tick } = fixture(t, midi);
  player.seek(.37);
  player.setPhrase({ start: .63, end: 1.21 });
  assert.equal(player.getSnapshot().position, .37);
  assert.equal(player.getSnapshot().loop, false);
  player.auditionPhrase();
  await waitForStart(player);
  assert.equal(player.getSnapshot().position, .63);
  assert.equal(player.getSnapshot().playing, true);
  fake.currentTime = .68;
  tick();
  assert.ok(Math.abs(player.getSnapshot().position - .73) < .001);
  assert.equal(player.getSnapshot().loop, true);
  player.pause();
  player.setPhrase(null);
  assert.equal(player.getSnapshot().phrase, null);
});

test('restoring acoustic piano while paused leaves the recording untouched until playback', async t => {
  const acoustic = buffer(1, 96_000, 48_000);
  const song = { ...recording, audio: undefined, audioUrl: '/api/recording.wav' };
  const { player, fake, original, plays } = fixture(t, song, 'running', async () => ({ get: () => acoustic }));
  const fetchAudio = t.mock.method(globalThis, 'fetch', async () => new Response(new ArrayBuffer(44)));

  assert.equal(await player.setPianoSound('acoustic'), true);
  assert.equal(player.getSnapshot().pianoSound, 'acoustic');
  assert.equal(player.getSnapshot().soundLoading, false);
  assert.equal(player.getSnapshot().source, 'recording');
  assert.equal(fetchAudio.mock.calls.length, 0);
  assert.equal(fake.decodeAudioData.mock.calls.length, 0);

  player.toggle();
  await waitForStart(player);
  assert.equal(fetchAudio.mock.calls.length, 1);
  assert.equal(fake.decodeAudioData.mock.calls.length, 1);
  assert.ok(plays.some(play => play.clip === original));
  assert.ok(plays.some(play => play.clip === acoustic));
});

test('installs the sound restored while the first playback is still opening', async t => {
  const acoustic = buffer(1, 96_000, 48_000);
  const song = { ...recording, audio: undefined, audioUrl: '/api/recording.wav' };
  const { player, plays } = fixture(t, song, 'running', async () => ({ get: () => acoustic }));
  let release!: (response: Response) => void;
  const response = new Promise<Response>(resolve => { release = resolve; });
  const fetchAudio = t.mock.method(globalThis, 'fetch', () => response);

  player.setSource('midi');
  player.toggle();
  await nextTurn();
  assert.equal(player.getSnapshot().starting, true);
  assert.equal(fetchAudio.mock.calls.length, 1);
  assert.equal(await player.setPianoSound('acoustic'), true);
  release(new Response(new ArrayBuffer(44)));
  await waitForStart(player);
  assert.equal(player.getSnapshot().playing, true);
  assert.equal(fetchAudio.mock.calls.length, 1);
  assert.ok(plays.some(play => play.clip === acoustic));
});

test('switches a playing loop to the acoustic bank at its current held-note offset', async t => {
  const acoustic = buffer(1, 96_000, 48_000);
  const { player, fake, plays, tick } = fixture(t, midi, 'running', async () => ({ get: () => acoustic }));
  player.toggleLoop();
  player.toggle();
  await waitForStart(player);
  fake.currentTime = 1.55;
  tick();
  assert.equal(await player.setPianoSound('acoustic'), true);
  await waitForStart(player);

  const snapshot = player.getSnapshot();
  assert.equal(snapshot.playing, true);
  assert.equal(snapshot.loop, true);
  assert.equal(snapshot.pianoSound, 'acoustic');
  assert.equal(snapshot.position, 1.55);
  assert.ok(plays.some(play => play.clip === acoustic && play.offset === 1.55));

  player.pause();
  assert.equal(await player.setPianoSound('electric'), true);
  assert.equal(player.getSnapshot().playing, false);
  assert.equal(player.getSnapshot().position, 1.55);
});

test('keeps Original playing when the acoustic bank fails, then retries and reuses Original', async t => {
  const acoustic = buffer(1, 96_000, 48_000);
  let requests = 0;
  const { player, fake, original, plays } = fixture(t, recording, 'running', async () => {
    if (++requests === 1) throw new Error('interrupted request');
    return { get: () => acoustic };
  });
  player.toggle();
  await waitForStart(player);
  const originalStarts = () => plays.filter(play => play.clip === original).length;
  const starts = originalStarts();
  assert.equal(await player.setPianoSound('acoustic'), false);
  assert.ok(player.getSnapshot().soundError);
  assert.equal(player.getSnapshot().source, 'recording');
  assert.equal(player.getSnapshot().pianoSound, 'electric');
  assert.equal(player.getSnapshot().playing, true);

  assert.equal(await player.setPianoSound('acoustic'), true);
  assert.equal(player.getSnapshot().soundError, null);
  assert.equal(originalStarts(), starts);
  assert.equal(fake.decodeAudioData.mock.calls.length, 1);
  player.setSource('midi');
  await waitForStart(player);
  assert.equal(player.getSnapshot().playing, true);
  assert.equal(player.getSnapshot().source, 'midi');
  assert.ok(plays.some(play => play.clip === acoustic));
});
