/** React lifecycle adapter for the legacy audio engine. */
"use client";

import { useEffect, useState } from 'react';
import {
  AudioEngine, type TransportState,
  type TimeEventPayload, type StateEventPayload, type ErrorEventPayload,
} from '@/features/audio-engine/core';
import { connectAudioEngine } from './engine-lifecycle';

export interface UseAudioEngineResult {
  engine: AudioEngine | null;
  transportState: TransportState;
  isInitialized: boolean;
  error: string | null;
}

const initialTransport: TransportState = { isPlaying: false, currentTime: 0, duration: 0 };

/** Each project owns one engine; disposed or superseded engines cannot publish state. */
export function useAudioEngine(projectId: string): UseAudioEngineResult {
  const [result, setResult] = useState<UseAudioEngineResult & { projectId: string } | null>(null);

  const [requestedProjectId, setRequestedProjectId] = useState(projectId);
  if (requestedProjectId !== projectId) {
    setRequestedProjectId(projectId);
    setResult(null);
  }

  useEffect(() => {
    const engine = new AudioEngine();
    const onTime = (payload: TimeEventPayload) => {
      setResult(previous => previous?.engine === engine
        ? { ...previous, transportState: { ...previous.transportState, currentTime: payload.currentTime } }
        : previous);
    };
    const onState = (payload: StateEventPayload) => {
      setResult(previous => previous?.engine === engine
        ? { ...previous, transportState: { ...previous.transportState, isPlaying: payload.isPlaying } }
        : previous);
    };
    const onError = (payload: ErrorEventPayload) => {
      setResult(previous => ({
        projectId, engine, isInitialized: previous?.engine === engine && previous.isInitialized,
        transportState: previous?.engine === engine ? previous.transportState : initialTransport,
        error: payload.message,
      }));
    };
    return connectAudioEngine(engine, {
      time: onTime, state: onState, error: onError,
      ready: () => setResult({ projectId, engine, isInitialized: true, transportState: initialTransport, error: null }),
    });
  }, [projectId]);

  return result?.projectId === projectId ? result : {
    engine: null, transportState: initialTransport, isInitialized: false, error: null,
  };
}
