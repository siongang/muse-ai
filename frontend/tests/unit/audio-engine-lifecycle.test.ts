import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { AudioEngine, AssetStatus, EngineEvent, type Session, type StateEventPayload, type ErrorEventPayload, type AssetLoadedEventPayload } from '../../src/features/audio-engine/core';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const result = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { result, resolve, reject };
}

function fixture(t: TestContext, initialState: AudioContextState = 'running') {
  let closes = 0;
  let starts = 0;
  let stops = 0;
  let disconnected = 0;
  let contexts = 0;
  let decodes = 0;
  const timers = new Set<number>();
  let nextTimer = 0;
  const resume = deferred<void>();
  const decode = deferred<AudioBuffer>();
  const response = deferred<Response>();
  const context = Object.assign(new EventTarget(), {
    state: initialState,
    currentTime: 0,
    destination: {},
    resume: async () => { await resume.result; context.state = 'running'; },
    close: async () => { closes++; context.state = 'closed'; },
    decodeAudioData: () => { decodes++; return decode.result; },
    createGain: () => node(),
    createStereoPanner: () => node(),
    createBufferSource: () => ({
      ...node(), start: () => { starts++; }, stop: () => { stops++; }, onended: null,
    }),
  });
  function node() {
    return { gain: { value: 1 }, pan: { value: 0 }, connect() {}, disconnect() { disconnected++; } };
  }
  function setTimer() {
    const id = ++nextTimer;
    timers.add(id);
    return id;
  }
  function AudioContextStub() {
    contexts++;
    return context;
  }
  const fetchAudio = t.mock.fn(() => response.result);
  const globals = {
    AudioContext: AudioContextStub, fetch: fetchAudio,
    window: { setTimeout: setTimer, clearTimeout: (id: number) => timers.delete(id), setInterval: setTimer },
    clearInterval: (id: number) => timers.delete(id),
  };
  const engine = new AudioEngine();
  t.after(() => engine.dispose());
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const states: boolean[] = [];
  const errors: string[] = [];
  const loaded: number[] = [];
  engine.on(EngineEvent.State, (event: StateEventPayload) => states.push(event.isPlaying));
  engine.on(EngineEvent.Error, (event: ErrorEventPayload) => errors.push(event.message));
  engine.on(EngineEvent.AssetLoaded, (event: AssetLoadedEventPayload) => loaded.push(event.duration));
  return { engine, context, resume, decode, response, states, errors, loaded, fetchAudio, timers,
    counts: () => ({ contexts, closes, starts, stops, disconnected, decodes }),
    interrupt: () => {
      context.state = 'suspended';
      context.dispatchEvent(new Event('statechange'));
    },
  };
}

const session: Session = { masterGain: 1, tracks: [{
  id: 'track', gain: 1, mute: false, solo: false, pan: 0,
  clips: [{ id: 'clip', assetId: 'audio', start: 0, in: 0, duration: 4 }],
}] };
const empty: Session = { tracks: [], masterGain: 1 };
const asset = { id: 'audio', url: '/audio.wav' };
const buffer = { duration: 4 } as AudioBuffer;
const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));

test('concurrent initialization shares one context and disposal fences late resume', async t => {
  const f = fixture(t, 'suspended');
  const first = f.engine.init();
  assert.equal(f.engine.init(), first);
  assert.equal(f.counts().contexts, 1);
  f.engine.dispose();
  f.engine.dispose();
  f.resume.resolve();
  await assert.rejects(first, /disposed/);
  await assert.rejects(f.engine.init(), /disposed/);
  assert.deepEqual(f.counts(), { contexts: 1, closes: 1, starts: 0, stops: 0, disconnected: 0, decodes: 0 });
  assert.deepEqual(f.errors, []);
});

test('failed initialization releases its context and can be retried', async t => {
  const f = fixture(t, 'suspended');
  const init = f.engine.init();
  f.resume.reject(new Error('blocked'));
  await assert.rejects(init, /blocked/);
  assert.deepEqual(f.errors, ['Failed to initialize audio engine']);
  assert.equal(f.counts().closes, 1);
  f.context.state = 'running';
  await f.engine.init();
  assert.equal(f.counts().contexts, 2);
});

test('preloads share one fetch and decode and leave the decoded duration cached', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.addAsset(asset);
  const first = f.engine.preloadAsset(asset.id);
  const second = f.engine.preloadAsset(asset.id);
  f.response.resolve(new Response(new ArrayBuffer(8)));
  await nextTurn();
  assert.equal(f.counts().decodes, 1);
  assert.equal(f.fetchAudio.mock.callCount(), 1);
  assert.equal(f.engine.getAssetStatus(asset.id), AssetStatus.Loading);
  f.decode.resolve(buffer);
  assert.deepEqual(await Promise.all([first, second]), [4, 4]);
  f.engine.addAsset(asset);
  assert.equal(await f.engine.preloadAsset(asset.id), 4);
  assert.deepEqual(f.loaded, [4]);
});

for (const cancel of ['pause', 'seek', 'session replacement', 'interruption', 'disposal'] as const) {
  test(`${cancel} cancels play waiting for resume without scheduling sound`, async t => {
    const f = fixture(t);
    await f.engine.init();
    f.engine.loadSession(session);
    f.engine.addAsset(asset);
    f.response.resolve(new Response(new ArrayBuffer(8)));
    f.decode.resolve(buffer);
    await f.engine.preloadAsset(asset.id);
    f.context.state = 'suspended';
    const playing = f.engine.play();
    assert.equal(f.engine.play(), playing);
    if (cancel === 'pause') f.engine.pause();
    if (cancel === 'seek') f.engine.seek(2);
    if (cancel === 'session replacement') f.engine.loadSession(empty);
    if (cancel === 'interruption') f.interrupt();
    if (cancel === 'disposal') f.engine.dispose();
    f.resume.resolve();
    assert.equal(await playing, false);
    assert.deepEqual(f.states, []);
    assert.equal(f.counts().starts, 0);
    assert.equal(f.timers.size, 0);
    assert.equal(f.engine.getCurrentTime(), cancel === 'seek' ? 2 : 0);
  });
}

for (const cancel of ['replace session', 'dispose'] as const) {
  test(`${cancel} discards an in-flight decode without publishing readiness or caching it`, async t => {
    const f = fixture(t);
    await f.engine.init();
    f.engine.loadSession(session);
    f.engine.addAsset(asset);
    f.response.resolve(new Response(new ArrayBuffer(8)));
    const loading = f.engine.preloadAsset(asset.id);
    await nextTurn();
    assert.equal(f.counts().decodes, 1);
    if (cancel === 'dispose') f.engine.dispose();
    else f.engine.loadSession(session);
    f.decode.resolve(buffer);
    await assert.rejects(loading, { name: 'AbortError' });
    assert.equal(f.engine.getAssetStatus(asset.id), AssetStatus.NotLoaded);
    assert.deepEqual(f.loaded, []);
    assert.deepEqual(f.errors, []);
  });
}

test('a late fetch after session replacement cannot enter decode', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.addAsset(asset);
  const loading = f.engine.preloadAsset(asset.id);
  f.engine.loadSession(session);
  f.response.resolve(new Response(new ArrayBuffer(8)));
  await assert.rejects(loading, { name: 'AbortError' });
  assert.equal(f.counts().decodes, 0);
});

test('play waits for the required decode while pause leaves the asset available for retry', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.loadSession(session);
  f.engine.addAsset(asset);
  f.response.resolve(new Response(new ArrayBuffer(8)));
  const playing = f.engine.play();
  await nextTurn();
  assert.equal(f.counts().starts, 0);
  f.engine.pause();
  f.decode.resolve(buffer);
  assert.equal(await playing, false);
  assert.equal(await f.engine.play(), true);
  assert.equal(f.counts().starts, 1);
});

test('a rejected playback resume surfaces an error without starting transport', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.context.state = 'suspended';
  const playing = f.engine.play();
  f.resume.reject(new Error('blocked'));
  await assert.rejects(playing, /blocked/);
  assert.deepEqual(f.errors, ['Playback failed to start']);
  assert.deepEqual(f.states, []);
  assert.equal(f.timers.size, 0);
});

test('interruption freezes the position and explicit play resumes; disposal releases resources once', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.loadSession(session);
  f.engine.addAsset(asset);
  f.response.resolve(new Response(new ArrayBuffer(8)));
  f.decode.resolve(buffer);
  assert.equal(await f.engine.play(), true);
  f.context.currentTime = 1.5;
  f.interrupt();
  assert.equal(f.engine.getCurrentTime(), 1.5);
  assert.deepEqual(f.states, [true, false]);
  assert.equal(f.timers.size, 0);
  f.context.state = 'running';
  f.context.dispatchEvent(new Event('statechange'));
  assert.equal(f.engine.isPlaying(), false);
  assert.equal(await f.engine.play(), true);
  assert.equal(f.counts().starts, 2);
  f.engine.dispose();
  f.engine.dispose();
  assert.equal(f.timers.size, 0);
  assert.equal(f.counts().stops, 2);
  assert.equal(f.counts().disconnected, 5);
  assert.equal(f.counts().closes, 1);
  assert.equal(f.engine.getAssetStatus(asset.id), AssetStatus.NotLoaded);
  assert.deepEqual(f.engine.getSession(), empty);
});

test('a failed decode reports the error and the same asset can be retried', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.addAsset(asset);
  const first = f.engine.preloadAsset(asset.id);
  f.response.resolve(new Response(new ArrayBuffer(8)));
  f.decode.reject(new Error('invalid audio'));
  await assert.rejects(first, /invalid audio/);
  assert.equal(f.engine.getAssetStatus(asset.id), AssetStatus.Error);

  f.fetchAudio.mock.mockImplementation(async () => new Response(new ArrayBuffer(8)));
  f.context.decodeAudioData = async () => buffer;
  assert.equal(await f.engine.preloadAsset(asset.id), 4);
  assert.deepEqual(f.errors, ['Failed to load asset audio']);
  assert.deepEqual(f.loaded, [4]);
});
