import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Clock } from '../../src/features/audio-engine/core/clock';
import { Scheduler } from '../../src/features/audio-engine/core/scheduler';
import { AudioEngine } from '../../src/features/audio-engine/core/engine';
import type { Clip, Session } from '../../src/features/audio-engine/core/types';

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} should equal ${expected}`);
}

function timers() {
  let nextId = 0;
  const pending = new Map<number, () => void>();
  return {
    pending,
    setTimeout(callback: () => void) { pending.set(++nextId, callback); return nextId; },
    clearTimeout(id: number) { pending.delete(id); },
    tick() {
      const entry = pending.entries().next().value;
      assert.ok(entry, 'expected a queued scheduler tick');
      pending.delete(entry[0]);
      entry[1]();
    },
  };
}

const track = (id: string, clips: Clip[], extra = {}) => ({
  id, clips, gain: 1, pan: 0, mute: false, solo: false, ...extra,
});
const clip = (id: string, start: number, duration = 1, sourceIn = 0): Clip => ({
  id, start, duration, in: sourceIn, assetId: id,
});

function fixture(t: TestContext, clips: Clip[], origin = 0, contextOrigin = 0) {
  const context = { currentTime: contextOrigin, sampleRate: 48000 };
  const clock = new Clock(context);
  const timer = timers();
  const starts: { id: string; trackId: string; when: number; offset: number; duration: number }[] = [];
  const graph = {
    createClipSource(clip: Clip, _buffer: AudioBuffer, trackId: string, when: number, offset: number, duration: number) {
      starts.push({ id: clip.id, trackId, when, offset, duration });
      return {} as AudioBufferSourceNode;
    },
  };
  const buffers = new Map(clips.map(c => [c.assetId, { duration: 30 } as AudioBuffer]));
  const session: Session = { tracks: [track('audio', clips)], masterGain: 1 };
  const scheduler = new Scheduler(context, graph, clock, session, buffers, timer);
  t.after(() => scheduler.stop());
  clock.start(origin);
  return { context, clock, timer, starts, scheduler, session, buffers };
}

test('paused clock retains the position reached, including conversion after a seek origin', () => {
  const context = { currentTime: 100, sampleRate: 48000 };
  const clock = new Clock(context);
  clock.start(12);
  context.currentTime = 100.75;
  near(clock.stop(), 12.75);
  context.currentTime = 150;
  near(clock.getCurrentTime(), 12.75);
  clock.start(clock.getCurrentTime());
  context.currentTime = 150.25;
  near(clock.getCurrentTime(), 13);
  clock.reset(3);
  near(clock.getCurrentTime(), 3);
});

for (const sampleRate of [44100, 48000]) {
  test(`delayed clip is placed at authored frame after the first look-ahead tick (${sampleRate} Hz)`, t => {
    const f = fixture(t, [clip('impulse', .21)]);
    f.scheduler.start(0);
    assert.equal(f.starts.length, 0);
    f.context.currentTime = .025;
    f.timer.tick();
    assert.equal(f.starts.length, 1);
    near(f.starts[0].when, .21);
    assert.equal(Math.round(f.starts[0].when * sampleRate), Math.round(.21 * sampleRate));
    near(f.starts[0].offset, 0);
    f.context.currentTime = .05;
    f.timer.tick();
    assert.equal(f.starts.length, 1, 'overlapping windows must not duplicate a source');
  });
}

test('seeked playback preserves source trim and absolute context origin', t => {
  const f = fixture(t, [clip('held', 9, 4, 2), clip('later', 10.21)], 10, 100);
  f.scheduler.start(10);
  assert.deepEqual(f.starts[0], { id: 'held', trackId: 'audio', when: 100, offset: 3, duration: 3 });
  f.context.currentTime = 100.025;
  f.timer.tick();
  near(f.starts[1].when, 100.21);
  near(f.starts[1].offset, 0);
});

test('a long scheduling stall skips expired clips and catches active audio up to the clock', t => {
  const f = fixture(t, [clip('expired', .21, .1), clip('active', .25, 2, 3)]);
  f.scheduler.start(0);
  f.context.currentTime = 1;
  f.timer.tick();
  assert.equal(f.starts.length, 1);
  assert.deepEqual(f.starts[0], { id: 'active', trackId: 'audio', when: 1, offset: 3.75, duration: 1.25 });
});

test('a buffer arriving after the look-ahead cursor passed is started at its current source offset', t => {
  const f = fixture(t, [clip('late', .1, 1, 2)]);
  f.buffers.clear();
  f.scheduler.start(0);
  f.context.currentTime = .5;
  f.buffers.set('late', { duration: 30 } as AudioBuffer);
  f.timer.tick();
  near(f.starts[0].when, .5);
  near(f.starts[0].offset, 2.4);
  near(f.starts[0].duration, .6);
});

test('muted and solo-excluded sources keep running in sync behind mixer gains', t => {
  const f = fixture(t, [clip('muted', 0, 5), clip('other', 0, 5)]);
  f.session.tracks = [
    track('muted', [clip('muted', 0, 5)], { mute: true }),
    track('other', [clip('other', 0, 5)]),
    track('solo', [], { solo: true }),
  ];
  f.scheduler.start(0);
  assert.equal(f.starts.length, 2);
  f.session.tracks.forEach(t => { t.mute = false; t.solo = false; });
  f.context.currentTime = 1;
  f.timer.tick();
  assert.equal(f.starts.length, 2, 'unmuting must not restart or skip part of a source');
});

test('clips trimmed beyond the buffer do not play a spurious final millisecond', t => {
  const f = fixture(t, [clip('outside', 0, 1, 5)]);
  f.buffers.set('outside', { duration: 2 } as AudioBuffer);
  f.scheduler.start(0);
  assert.equal(f.starts.length, 0);
});

test('clip identity is scoped to its track even when IDs contain separators', t => {
  const f = fixture(t, [clip('c', 0), clip('b:c', 0)]);
  f.session.tracks = [track('a:b', [clip('c', 0)]), track('a', [clip('b:c', 0)])];
  f.scheduler.start(0);
  assert.equal(f.starts.length, 2);
});

test('stop cancels refill work and restart schedules one fresh run', t => {
  const f = fixture(t, [clip('audio', 0, 5)]);
  f.scheduler.start(0);
  f.scheduler.start(0);
  assert.equal(f.timer.pending.size, 1);
  f.scheduler.stop();
  assert.equal(f.timer.pending.size, 0);
  f.clock.stop();
  f.context.currentTime = 2;
  f.clock.start(1);
  f.scheduler.start(1);
  assert.equal(f.starts.length, 2);
  near(f.starts[1].when, 2);
  near(f.starts[1].offset, 1);
});

test('session solo policy and volume changes never reopen muted mixer paths', async t => {
  const gains: { gain: { value: number } }[] = [];
  const node = () => ({ connect() {}, disconnect() {} });
  class Context extends EventTarget {
    state = 'running';
    currentTime = 0;
    destination = node();
    createGain() { const g = { ...node(), gain: { value: 1 } }; gains.push(g); return g; }
    createStereoPanner() { return { ...node(), pan: { value: 0 } }; }
    close() { return Promise.resolve(); }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: Context });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'AudioContext', previous);
    else Reflect.deleteProperty(globalThis, 'AudioContext');
  });
  const engine = new AudioEngine();
  t.after(() => engine.dispose());
  await engine.init();
  engine.loadSession({ tracks: [track('a', [], { solo: true }), track('b', [])], masterGain: 1 });
  assert.equal(gains[2].gain.value, 0, 'initial solo must silence other tracks');
  engine.setTrackGain('b', .8);
  assert.equal(gains[2].gain.value, 0, 'volume must respect solo exclusion');
  engine.setTrackSolo('a', false);
  near(gains[2].gain.value, .8);
  engine.setTrackMute('b', true);
  engine.setTrackGain('b', .6);
  assert.equal(gains[2].gain.value, 0, 'volume must respect mute');
  engine.setTrackMute('b', false);
  near(gains[2].gain.value, .6);
});

test('one epoch maps the exact right boundary to the left and bounds unsafe occurrences', () => {
  const context = { currentTime: 8, sampleRate: 48000 };
  const clock = new Clock(context);
  assert.throws(() => clock.start(0, { loop: { start: 0, end: Number.MIN_VALUE } }), /render quantum/);
  clock.start(2.125, { loop: { start: 2, end: 2.25 }, rate: .5 });
  near(clock.toTimelineTime(8.125), 2.1875);
  near(clock.toTimelineTime(8.25), 2);
  near(clock.toTimelineTime(8.25 + 100 * .5), 2);
  clock.start(0, { loop: { start: 0, end: .004 } });
  assert.deepEqual([...clock.spansBetween(1e14, 1e14 + .2)], []);
});

test('an already-dispatched timer from an old occurrence cannot refill after a restart', t => {
  const f = fixture(t, [clip('pulse', .1, .05)]);
  f.clock.start(.1, { loop: { start: .1, end: .2 } });
  f.scheduler.start(.1);
  const oldTick = f.timer.pending.values().next().value;
  assert.ok(oldTick);
  f.scheduler.stop();
  f.context.currentTime = 2;
  f.clock.start(.4, { loop: { start: .4, end: .58 } });
  f.scheduler.start(.4);
  const count = f.starts.length;
  oldTick();
  assert.equal(f.timer.pending.size, 1);
  assert.equal(f.starts.length, count);
});

test('after losing a loop horizon, recovery trims an active clip inside the current occurrence', t => {
  const f = fixture(t, [clip('held', .75, .6, .25)], 1);
  f.clock.start(1, { loop: { start: 1, end: 1.125 } });
  f.scheduler.start(1);
  assert.equal(f.starts.length, 2);

  f.context.currentTime = .5625;
  f.timer.tick();
  const resumed = f.starts[2];
  near(resumed.when, .5625);
  near(resumed.offset, .5625);
  near(resumed.duration, .0625);
  assert.ok(f.starts.slice(2).every(source => source.when >= f.context.currentTime));
  assert.equal(f.scheduler.getStatus().scheduledClipCount, 3);
});

test('the opening click still attacks when the audio clock advances before the first tick', t => {
  const f = fixture(t, [clip('old', .98, .1), clip('opening', 1, .01), clip('late', 1.05, .1)], 1, 4);
  f.session.tracks[0].kind = 'click';
  f.context.currentTime = 4.02;
  f.scheduler.start(1);
  assert.deepEqual(f.starts.map(start => start.id), ['opening', 'late']);
  near(f.starts[0].when, 4.02);
  near(f.starts[0].offset, 0);
  near(f.starts[0].duration, .01);
});

test('count-in freezes source time and scales with the shared rate at repeated wraps', () => {
  const clock = new Clock({ currentTime: 0, sampleRate: 48000 });
  clock.start(1, { loop: { start: 1, end: 1.25 }, rate: .5, lead: .125, repeatLead: .125 });
  assert.equal(clock.toTimelineTime(.125), 1);
  assert.equal(clock.toTimelineTime(.5), 1.125);
  assert.equal(clock.toTimelineTime(.875), 1);
  assert.equal(clock.toTimelineTime(1.25), 1.125);
  assert.deepEqual([...clock.spansBetween(.7, 1.1)].map(span => [span.countIn ?? false, span.contextStart, span.contextEnd]), [
    [false, .25, .75], [true, .75, 1], [false, 1, 1.5],
  ]);
});

test('later scheduler ticks finish a full count-in and queue it again at a wrap', t => {
  const f = fixture(t, [clip('song', 1, .5)], 1);
  const cue = clip('opening-click', 1, .05);
  const buffer = { duration: .05 } as AudioBuffer;
  f.buffers.set(cue.assetId, buffer);
  f.session.tracks.push({ ...track('click', [cue]), kind: 'click' });
  const countIn = {
    trackId: 'click', targetSeconds: 1, duration: 2, repeat: true,
    pulses: [0, .5, 1, 1.5].map(seconds => ({ seconds, buffer })),
  };
  f.clock.start(1, { loop: { start: 1, end: 1.5 }, lead: 2, repeatLead: 2 });
  f.scheduler.start(1, countIn);
  assert.deepEqual(f.starts.map(({ trackId, when }) => [trackId, when]), [['click', 0]]);

  for (let tick = 1; tick <= 180; tick++) {
    f.context.currentTime = tick * .025;
    f.timer.tick();
  }

  assert.deepEqual(f.starts.map(({ id, when }) => [id, when]).slice(0, 12), [
    ['0', 0], ['1', .5], ['2', 1], ['3', 1.5],
    ['song', 2], ['opening-click', 2],
    ['0', 2.5], ['1', 3], ['2', 3.5], ['3', 4],
    ['song', 4.5], ['opening-click', 4.5],
  ]);
  assert.equal(f.starts.length, 12);
});
