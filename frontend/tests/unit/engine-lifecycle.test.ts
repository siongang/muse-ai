import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from '../../src/features/audio-engine/core/events';
import { EngineEvent } from '../../src/features/audio-engine/core/types';
import { connectAudioEngine } from '../../src/features/audio-engine/hooks/engine-lifecycle';

function deferredEngine() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  const emitter = new EventEmitter();
  let disposals = 0;
  const engine = {
    on: emitter.on.bind(emitter), off: emitter.off.bind(emitter),
    init: () => promise, dispose: () => { disposals++; },
  };
  return { engine, emitter, resolve, reject, disposals: () => disposals };
}

function callbacks() {
  const events: string[] = [];
  return {
    events, ready: () => { events.push('ready'); }, time: () => { events.push('time'); },
    state: () => { events.push('state'); }, error: () => { events.push('error'); },
  };
}

test('an engine resolving after project cleanup is disposed and cannot publish readiness', async () => {
  const old = deferredEngine();
  const oldCallbacks = callbacks();
  const stop = connectAudioEngine(old.engine, oldCallbacks);
  stop();
  old.resolve();
  await Promise.resolve();
  assert.deepEqual(oldCallbacks.events, []);
  assert.equal(old.disposals(), 1);
  assert.equal(old.emitter.listenerCount(EngineEvent.Time), 0);
});

test('switching projects ignores old engine events and failures while the new engine starts', async () => {
  const old = deferredEngine();
  const next = deferredEngine();
  const oldCallbacks = callbacks();
  const nextCallbacks = callbacks();
  const stopOld = connectAudioEngine(old.engine, oldCallbacks);
  stopOld();
  const stopNext = connectAudioEngine(next.engine, nextCallbacks);
  old.emitter.emit(EngineEvent.Time, { currentTime: 12 });
  old.reject(new Error('old init failed'));
  next.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(oldCallbacks.events, []);
  assert.deepEqual(nextCallbacks.events, ['ready']);
  next.emitter.emit(EngineEvent.Time, { currentTime: 1 });
  assert.deepEqual(nextCallbacks.events, ['ready', 'time']);
  stopNext();
  assert.equal(next.disposals(), 1);
});

test('current initialization failure publishes an error and cleanup removes all handlers', async () => {
  const current = deferredEngine();
  const events = callbacks();
  const stop = connectAudioEngine(current.engine, events);
  current.reject(new Error('audio unavailable'));
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(events.events, ['error']);
  stop();
  for (const kind of [EngineEvent.Time, EngineEvent.State, EngineEvent.Error]) {
    assert.equal(current.emitter.listenerCount(kind), 0);
  }
});
