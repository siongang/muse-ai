import { EngineEvent, type AudioEngine, type TimeEventPayload, type StateEventPayload, type ErrorEventPayload } from '../core';

type Engine = Pick<AudioEngine, 'on' | 'off' | 'init' | 'dispose'>;
interface Callbacks {
  ready: () => void;
  time: (payload: TimeEventPayload) => void;
  state: (payload: StateEventPayload) => void;
  error: (payload: ErrorEventPayload) => void;
}

/** Own a single initialization attempt and all its event listeners. */
export function connectAudioEngine(engine: Engine, callbacks: Callbacks): () => void {
  let cancelled = false;
  const time = (payload: TimeEventPayload) => { if (!cancelled) callbacks.time(payload); };
  const state = (payload: StateEventPayload) => { if (!cancelled) callbacks.state(payload); };
  let errorReported = false;
  const error = (payload: ErrorEventPayload) => {
    if (cancelled) return;
    errorReported = true;
    callbacks.error(payload);
  };
  engine.on(EngineEvent.Time, time);
  engine.on(EngineEvent.State, state);
  engine.on(EngineEvent.Error, error);
  engine.init().then(() => {
    if (!cancelled) callbacks.ready();
  }).catch(() => {
    if (!cancelled && !errorReported) callbacks.error({ message: 'Failed to initialize audio engine' });
  });
  return () => {
    if (cancelled) return;
    cancelled = true;
    engine.off(EngineEvent.Time, time);
    engine.off(EngineEvent.State, state);
    engine.off(EngineEvent.Error, error);
    engine.dispose();
  };
}
