import type { Session, Track } from './types';

export type TransportSourceKind = 'audio' | 'recording' | 'stem' | 'midi' | 'click';
export type TransportStatus = 'idle' | 'ready' | 'starting' | 'playing' | 'paused' | 'interrupted' | 'error' | 'disposed';
export type TrackMix = Pick<Track, 'gain' | 'pan' | 'mute' | 'solo'>;

export interface TransportSourceSnapshot extends Readonly<TrackMix> {
  readonly id: string;
  readonly kind: TransportSourceKind;
  /** Effective track routing before master gain. */
  readonly audible: boolean;
}

/** A half-open range in source seconds. */
export interface TransportLoop {
  readonly start: number;
  readonly end: number;
}

export interface TransportSnapshot {
  readonly status: TransportStatus;
  readonly position: number;
  readonly duration: number;
  readonly rate: 1;
  readonly loop: TransportLoop | null;
  readonly masterGain: number;
  readonly sources: readonly TransportSourceSnapshot[];
  readonly error: string | null;
}

export interface PreparedCountIn {
  readonly trackId: string;
  readonly targetSeconds: number;
  readonly duration: number;
  readonly repeat: boolean;
  readonly pulses: readonly { readonly seconds: number; readonly buffer: AudioBuffer }[];
}

export interface PreparedTransportSession {
  readonly session: Session;
  readonly buffers: ReadonlyMap<string, AudioBuffer>;
  readonly countIn?: PreparedCountIn;
}

/** One source-seconds snapshot and command endpoint for all views of a session. */
export interface SharedTransport {
  readonly getSnapshot: () => TransportSnapshot;
  readonly subscribe: (listener: () => void) => () => void;
  init(): Promise<void>;
  loadPreparedSession(prepared: PreparedTransportSession): void;
  play(): Promise<boolean>;
  pause(): void;
  stop(): void;
  seek(sourceSeconds: number): void;
  setLoop(loop: TransportLoop | null): void;
  setTrackMix(trackId: string, mix: Partial<TrackMix>): void;
  setMasterGain(gain: number): void;
  dispose(): void;
}

export const emptyTransportSnapshot: TransportSnapshot = Object.freeze({
  status: 'idle', position: 0, duration: 0, rate: 1, loop: null,
  masterGain: 1, sources: Object.freeze([]), error: null,
});
