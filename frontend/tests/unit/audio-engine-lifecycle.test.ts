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
  const scheduledBuffers: (AudioBuffer | null)[] = [];
  const timers = new Set<number>();
  let nextTimer = 0;
  const resume = deferred<void>();
  const decode = deferred<AudioBuffer>();
  const response = deferred<Response>();
  const context = Object.assign(new EventTarget(), {
    state: initialState,
    currentTime: 0,
    sampleRate: 48000,
    destination: {},
    resume: async () => { await resume.result; context.state = 'running'; },
    close: async () => { closes++; context.state = 'closed'; },
    decodeAudioData: () => { decodes++; return decode.result; },
    createGain: () => node(),
    createStereoPanner: () => node(),
    createBufferSource: () => ({
      ...node(), buffer: null as AudioBuffer | null,
      start() { starts++; scheduledBuffers.push(this.buffer); },
      stop: () => { stops++; }, onended: null,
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
  return { engine, context, resume, decode, response, states, errors, loaded, fetchAudio, timers, scheduledBuffers,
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

for (const cancel of ['pause', 'seek', 'loop edit', 'session replacement', 'interruption', 'disposal'] as const) {
  test(`${cancel} cancels play waiting for resume without scheduling sound`, async t => {
    const f = fixture(t);
    await f.engine.init();
    f.engine.loadSession(session);
    f.engine.addAsset(asset);
    f.response.resolve(new Response(new ArrayBuffer(8)));
    f.decode.resolve(buffer);
    await f.engine.preloadAsset(asset.id);
    if (cancel === 'seek') f.engine.setLoop({ start: .5, end: 1.5 });
    f.context.state = 'suspended';
    const playing = f.engine.play();
    assert.equal(f.engine.play(), playing);
    if (cancel === 'pause') f.engine.pause();
    if (cancel === 'seek') f.engine.seek(2);
    if (cancel === 'loop edit') f.engine.setLoop({ start: .5, end: 1.5 });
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

test('track, note and rhythm views share immutable snapshots across a subscriber remount', async t => {
  const f = fixture(t);
  await f.engine.init();
  const { tracks } = session;
  const input: Session = {
    masterGain: 1,
    tracks: (['stem', 'midi', 'click'] as const).map(kind => ({
      ...tracks[0], id: kind, kind,
    })),
  };
  f.engine.loadPreparedSession({ session: input, buffers: new Map([[asset.id, buffer]]) });
  const readTrackView = f.engine.getSnapshot;
  const readNoteView = f.engine.getSnapshot;
  const readRhythmView = f.engine.getSnapshot;
  const before = readTrackView();
  assert.equal(before.duration, 4);
  assert.deepEqual(before.sources.map(source => source.kind), ['stem', 'midi', 'click']);
  assert.ok(Object.isFrozen(before) && Object.isFrozen(before.sources) && Object.isFrozen(before.sources[0]));

  f.context.state = 'suspended';
  const updates: string[] = [];
  const removeTrackView = f.engine.subscribe(() => updates.push(readTrackView().status));
  const play = f.engine.play();
  assert.equal(readNoteView().status, 'starting');
  await Promise.resolve();
  removeTrackView();
  const removeRemountedView = f.engine.subscribe(() => updates.push(readRhythmView().status));
  f.resume.resolve();
  assert.ok(await play);
  assert.deepEqual(updates, ['starting', 'playing']);
  assert.equal(f.counts().contexts, 1);
  assert.equal(f.counts().starts, 3);
  assert.equal(f.fetchAudio.mock.callCount(), 0);

  f.engine.setTrackMix('midi', { solo: true, pan: -.4 });
  const mixed = readTrackView();
  assert.equal(mixed.status, 'playing');
  assert.deepEqual(mixed.sources.map(source => source.audible), [false, true, false]);
  assert.equal(f.counts().starts, 3);
  assert.equal(f.counts().stops, 0);
  assert.equal(before.sources[1].pan, 0);
  assert.equal(input.tracks[1].pan, 0);
  removeRemountedView();

  f.context.currentTime = .75;
  f.engine.pause();
  assert.equal(readNoteView().position, .75);
  assert.equal(readRhythmView().status, 'paused');
  f.engine.stop();
  assert.equal(readRhythmView().position, 0);
});

test('disposing the transport clears snapshot listeners and fences a pending play during remount', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.loadPreparedSession({ session, buffers: new Map([[asset.id, buffer]]) });
  f.context.state = 'suspended';
  const updates: string[] = [];
  f.engine.subscribe(() => updates.push(f.engine.getSnapshot().status));
  const play = f.engine.play();
  f.engine.dispose();
  f.engine.subscribe(() => updates.push('subscribed to the disposed transport'));
  f.resume.resolve();
  assert.equal(await play, false);
  assert.deepEqual(updates, []);
  assert.equal(f.engine.getSnapshot().status, 'disposed');
  assert.equal(f.counts().starts, 0);
  assert.equal(f.counts().closes, 1);
  assert.equal(f.timers.size, 0);
});

test('a malformed prepared session leaves the current playing session intact', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.loadPreparedSession({ session, buffers: new Map([[asset.id, buffer]]) });
  assert.ok(await f.engine.play());
  const before = f.engine.getSnapshot();

  assert.throws(() => f.engine.loadPreparedSession({ session, buffers: new Map() }), /Missing prepared asset/);
  const malformed = { ...session, tracks: session.tracks.map(track => ({
    ...track, clips: track.clips.map(clip => ({ ...clip, start: NaN })),
  })) };
  assert.throws(() => f.engine.loadPreparedSession({ session: malformed, buffers: new Map([[asset.id, buffer]]) }),
    /finite start/);
  assert.throws(() => f.engine.seek(Infinity), /finite/);
  assert.equal(f.engine.getSnapshot(), before);
  assert.equal(f.counts().starts, 1);
  assert.equal(f.counts().stops, 0);
});

test('play after disposal keeps the same terminal snapshot and never opens a context', async t => {
  const f = fixture(t);
  f.engine.dispose();
  const disposed = f.engine.getSnapshot();

  const attempted = f.engine.play();
  assert.equal(f.engine.getSnapshot(), disposed);
  await assert.rejects(attempted, /disposed/);
  assert.equal(f.engine.getSnapshot(), disposed);
  assert.equal(disposed.status, 'disposed');
  assert.equal(f.counts().contexts, 0);
  assert.deepEqual(f.errors, []);
});

test('a ready subscriber can play the replacement without scheduling the old session again', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.loadPreparedSession({ session, buffers: new Map([[asset.id, buffer]]) });
  assert.ok(await f.engine.play());

  const replacementBuffer = { duration: 3 } as AudioBuffer;
  const replacement: Session = {
    ...session, tracks: session.tracks.map(track => ({
      ...track, id: 'new-track', clips: track.clips.map(clip => ({ ...clip, duration: 3 })),
    })),
  };
  const readySources: string[][] = [];
  const attempts: Promise<boolean>[] = [];
  f.engine.subscribe(() => {
    const snapshot = f.engine.getSnapshot();
    if (snapshot.status !== 'ready') return;
    readySources.push(snapshot.sources.map(source => source.id));
    attempts.push(f.engine.play());
  });
  f.engine.loadPreparedSession({ session: replacement, buffers: new Map([[asset.id, replacementBuffer]]) });
  await nextTurn();

  assert.deepEqual(await Promise.all(attempts), [true]);
  assert.deepEqual(readySources, [['new-track']]);
  assert.deepEqual(f.scheduledBuffers, [buffer, replacementBuffer]);
  assert.equal(f.engine.getSnapshot().status, 'playing');
  assert.equal(f.engine.getSnapshot().duration, 3);
});

test('seeking while playing publishes the restarted timeline without an intermediate paused snapshot', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.loadPreparedSession({ session, buffers: new Map([[asset.id, buffer]]) });
  assert.ok(await f.engine.play());

  const snapshots: [string, number][] = [];
  f.engine.subscribe(() => {
    const { status, position } = f.engine.getSnapshot();
    snapshots.push([status, position]);
    if (status === 'paused') f.engine.dispose();
  });
  f.engine.seek(2);
  await nextTurn();

  assert.deepEqual(snapshots, [['playing', 2]]);
  assert.equal(f.counts().starts, 2);
  assert.equal(f.counts().closes, 0);
});

test('a legacy stop event may dispose during seek without further events or restart', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.loadPreparedSession({ session, buffers: new Map([[asset.id, buffer]]) });
  assert.ok(await f.engine.play());

  const afterDisposal: string[] = [];
  f.engine.on(EngineEvent.State, ({ isPlaying }: StateEventPayload) => {
    if (!isPlaying) f.engine.dispose();
  });
  f.engine.on(EngineEvent.State, () => afterDisposal.push('state'));
  f.engine.on(EngineEvent.Time, () => afterDisposal.push('time'));
  f.engine.seek(2);
  await nextTurn();

  assert.equal(f.engine.getSnapshot().status, 'disposed');
  assert.equal(f.engine.getSnapshot().position, 0);
  assert.equal(f.counts().starts, 1);
  assert.equal(f.counts().closes, 1);
  assert.deepEqual(afterDisposal, []);
});

test('snapshot subscribers can pause without reversing the legacy state event order', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.loadPreparedSession({ session, buffers: new Map([[asset.id, buffer]]) });
  f.engine.subscribe(() => {
    if (f.engine.getSnapshot().status === 'playing') f.engine.pause();
  });

  assert.ok(await f.engine.play());
  await nextTurn();
  assert.deepEqual(f.states, [true, false]);
  assert.equal(f.engine.getSnapshot().status, 'paused');
  assert.equal(f.engine.isPlaying(), false);
});

test('unsubscribing before the notification turn prevents a stale callback after remount', async t => {
  const f = fixture(t);
  await f.engine.init();
  const positions: number[] = [];
  const listener = () => positions.push(f.engine.getSnapshot().position);
  const unsubscribe = f.engine.subscribe(listener);
  f.engine.seek(1);
  unsubscribe();
  const unsubscribeRemounted = f.engine.subscribe(listener);
  await nextTurn();
  assert.deepEqual(positions, []);

  f.engine.seek(2);
  f.engine.seek(3);
  await nextTurn();
  assert.deepEqual(positions, [3]);
  unsubscribeRemounted();
});

test('the armed loop is immutable and play, seek, edits, stop and replacement respect its range', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.loadPreparedSession({ session, buffers: new Map([[asset.id, buffer]]) });
  const range = { start: .5, end: .625 };
  f.engine.setLoop(range);
  range.start = .1;
  assert.deepEqual(f.engine.getSnapshot().loop, { start: .5, end: .625 });
  assert.ok(Object.isFrozen(f.engine.getSnapshot().loop));
  for (const invalid of [
    { start: NaN, end: 1 }, { start: 0, end: Infinity }, { start: -1, end: .2 },
    { start: .2, end: .2 }, { start: .4, end: .2 }, { start: 0, end: Number.MIN_VALUE },
    { start: 3, end: 5 },
  ]) assert.throws(() => f.engine.setLoop(invalid), RangeError);
  assert.equal(f.engine.getSnapshot().position, 0);

  assert.equal(await f.engine.play(), true);
  assert.equal(f.engine.getCurrentTime(), .5);
  f.context.currentTime = .1875;
  assert.equal(f.engine.getCurrentTime(), .5625);
  const starts = f.counts().starts;
  f.engine.setLoop({ start: .5, end: .625 });
  assert.equal(f.counts().starts, starts, 'unchanged loop must not restart the graph');
  f.engine.setLoop({ start: .4375, end: .625 });
  assert.equal(f.engine.getCurrentTime(), .4375, 'an active edit restarts even when the playhead is inside the new range');
  f.engine.setLoop({ start: 1, end: 1.125 });
  assert.equal(f.engine.getCurrentTime(), 1);
  assert.ok(f.counts().stops > 0, 'editing the loop must silence queued nodes');
  assert.equal(f.engine.isPlaying(), true);
  f.engine.seek(1.125);
  assert.equal(f.engine.getCurrentTime(), 1, 'running seek at the exclusive end re-enters at the start');

  f.engine.stop();
  assert.equal(f.engine.getSnapshot().position, 0);
  assert.deepEqual(f.engine.getSnapshot().loop, { start: 1, end: 1.125 });
  f.engine.seek(2);
  assert.equal(f.engine.getSnapshot().position, 2, 'paused seek may inspect a point outside the armed loop');
  assert.equal(await f.engine.play(), true);
  assert.equal(f.engine.getCurrentTime(), 1);
  f.context.currentTime += .0625;
  f.engine.setLoop(null);
  assert.equal(f.engine.isPlaying(), true);
  assert.equal(f.engine.getCurrentTime(), 1.0625, 'clearing an active loop retains the playhead');
  f.context.currentTime += .25;
  assert.equal(f.engine.getCurrentTime(), 1.3125);

  f.engine.setLoop({ start: 1, end: 1.5 });
  f.engine.loadPreparedSession({ session, buffers: new Map([[asset.id, buffer]]) });
  assert.equal(f.engine.getSnapshot().loop, null);
  assert.equal(f.engine.getSnapshot().position, 0);
  assert.equal(f.engine.isPlaying(), false);
});

test('muting click stops its queued sources and leaves the remaining transport playing', async t => {
  const f = fixture(t);
  await f.engine.init();
  f.engine.loadPreparedSession({
    session: { masterGain: 1, tracks: [
      ...session.tracks,
      { ...session.tracks[0], id: 'click', kind: 'click', clips: [
        { ...session.tracks[0].clips[0], id: 'beat', start: .1 },
      ] },
    ] },
    buffers: new Map([[asset.id, buffer]]),
  });
  assert.equal(await f.engine.play(), true);
  assert.equal(f.counts().starts, 2);
  f.engine.setTrackMix('click', { mute: true });
  assert.equal(f.counts().stops, 1);
  assert.equal(f.engine.isPlaying(), true);
});
