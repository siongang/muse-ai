/**
 * Audio Engine
 * 
 * Main audio engine class that orchestrates playback, mixing, and scheduling.
 * Provides a clean API for the UI layer.
 */

// Import enums as values (they exist at runtime)
import { AssetStatus, EngineEvent } from './types';
// Import types only
import type {
  AudioAsset,
  Session,
  EventHandler,
  TimeEventPayload,
  StateEventPayload,
  AssetLoadedEventPayload,
  ErrorEventPayload,
} from './types';
import { EventEmitter } from './events';
import { Clock, enterLoop, minimumLoopSeconds } from './clock';
import { AudioGraph } from './graph';
import { Scheduler } from './scheduler';
import { clamp, hasAnySoloTracks } from './utils';
import {
  emptyTransportSnapshot, type PreparedCountIn, type PreparedTransportSession, type SharedTransport,
  type TrackMix, type TransportLoop, type TransportSnapshot,
} from './transport';

type EngineContext = BaseAudioContext & Pick<AudioContext, 'resume' | 'close'>;

/**
 * Main Audio Engine class
 * 
 * Manages audio playback with Web Audio API.
 * Supports multi-track playback, mixing, and timeline control.
 * 
 * ARCHITECTURE:
 * - Pure TypeScript, no React dependencies
 * - Event-driven updates for UI consumption
 * - Separates data (Session) from runtime (AudioContext, nodes)
 * - Lookahead scheduling prevents drift
 */
export class AudioEngine implements SharedTransport {
  // Audio context and components
  private ctx: EngineContext | null = null;
  private graph: AudioGraph | null = null;
  private clock: Clock | null = null;
  private scheduler: Scheduler | null = null;
  private events = new EventEmitter();
  private snapshot = emptyTransportSnapshot;
  private listeners = new Set<() => void>();
  private pendingNotifications = new Set<() => void>();
  private notificationQueued = false;
  
  // State
  private countIn: PreparedCountIn | undefined;
  private session: Session = { tracks: [], masterGain: 1.0 };
  private assets: Map<string, AudioAsset> = new Map();
  private buffers: Map<string, AudioBuffer> = new Map();
  private assetStatuses: Map<string, AssetStatus> = new Map();
  private initialized: boolean = false;
  private disposed = false;
  private initialization: Promise<void> | null = null;
  private assetLoads = new Map<string, { controller: AbortController; result: Promise<number> }>();
  private playbackGeneration = 0;
  private pendingPlay: Promise<boolean> | null = null;
  
  // Playback state
  private _isPlaying: boolean = false;
  private currentTime: number = 0;
  
  // Time update interval
  private timeUpdateInterval: number | null = null;
  private timeUpdateRate: number = 100; // Update UI every 100ms
  
  constructor(private readonly createContext: () => EngineContext = () => new AudioContext()) {}

  readonly getSnapshot = (): TransportSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    const notify = () => listener();
    if (!this.disposed) this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
      this.pendingNotifications.delete(notify);
    };
  };

  private publish(patch: Partial<TransportSnapshot>): void {
    if (this.disposed && patch.status !== 'disposed') return;
    this.snapshot = Object.freeze({ ...this.snapshot, ...patch });
    if (this.listeners.size === 0) return;

    // Observers see the settled command after legacy events have been delivered.
    for (const listener of this.listeners) this.pendingNotifications.add(listener);
    if (this.notificationQueued) return;
    this.notificationQueued = true;
    queueMicrotask(() => {
      this.notificationQueued = false;
      const pending = this.pendingNotifications;
      this.pendingNotifications = new Set();
      for (const listener of pending) {
        if (!this.listeners.has(listener)) continue;
        try {
          listener();
        } catch (error) {
          console.error('Error in transport subscriber', error);
        }
      }
    });
  }

  /**
   * Initialize the audio engine
   * Must be called from a user gesture (click, touch, etc.)
   */
  init(): Promise<void> {
    if (this.disposed) return Promise.reject(new Error('Audio engine disposed'));
    if (this.initialized) return Promise.resolve();
    this.initialization ??= this.initialize().finally(() => {
      this.initialization = null;
    });
    return this.initialization;
  }

  private async initialize(): Promise<void> {
    try {
      const context = this.createContext();
      this.ctx = context;
      if (context.state !== 'running') await context.resume();
      if (this.disposed) throw new Error('Audio engine disposed');
      if (context.state !== 'running') throw new Error('Audio context is not running');

      this.graph = new AudioGraph(context);
      this.clock = new Clock(context);
      this.scheduler = new Scheduler(context, this.graph, this.clock, this.session, this.buffers);
      context.addEventListener('statechange', this.handleContextState);
      this.initialized = true;
      if (this.snapshot.status !== 'starting') this.publish({ status: 'ready', error: null });
    } catch (error) {
      if (!this.disposed) {
        this.releaseContext();
        this.emitError('Failed to initialize audio engine', error as Error);
      }
      throw error;
    }
  }

  /** Disposal is terminal. Each new owner creates its own engine. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.events.clear();
    this.listeners.clear();
    this.pendingNotifications.clear();
    this.haltPlayback();
    this.cancelAssetLoads();
    this.releaseContext();
    this.assets.clear();
    this.buffers.clear();
    this.assetStatuses.clear();
    this.session = { tracks: [], masterGain: 1 };
    this.countIn = undefined;
    this.currentTime = 0;
    this.publish({ ...emptyTransportSnapshot, status: 'disposed' });
  }

  private releaseContext(): void {
    const context = this.ctx;
    this.ctx = null;
    this.initialized = false;
    this.scheduler?.stop();
    this.graph?.dispose();
    this.graph = null;
    this.clock = null;
    this.scheduler = null;
    context?.removeEventListener('statechange', this.handleContextState);
    if (context && context.state !== 'closed') {
      void context.close().catch(error => console.error('Failed to close audio context', error));
    }
  }

  private handleContextState = (): void => {
    if (this.ctx?.state === 'running') return;
    const interrupted = this._isPlaying || this.snapshot.status === 'starting';
    const wasPlaying = this.haltPlayback();
    if (!interrupted) return;
    this.publish({ status: 'interrupted', position: this.currentTime });
    this.emitHalt(wasPlaying);
  };

  // ============================================
  // ASSET MANAGEMENT
  // ============================================
  
  /**
   * Add an audio asset
   * @param asset - Audio asset to add
   */
  addAsset(asset: AudioAsset): void {
    if (this.disposed) throw new Error('Audio engine disposed');
    if (this.assets.get(asset.id)?.url === asset.url) return;
    this.cancelAssetLoad(asset.id);
    this.assets.set(asset.id, { ...asset });
    this.buffers.delete(asset.id);
    this.assetStatuses.delete(asset.id);
  }

  /** Concurrent callers receive the same decoded duration or failure. */
  async preloadAsset(assetId: string): Promise<number> {
    if (!this.initialized || !this.ctx) throw new Error('Audio engine not initialized');
    const buffer = this.buffers.get(assetId);
    if (buffer) return buffer.duration;
    const asset = this.assets.get(assetId);
    if (!asset) throw new Error(`Asset ${assetId} not found`);
    const existing = this.assetLoads.get(assetId);
    if (existing) return existing.result;

    const controller = new AbortController();
    this.assetStatuses.set(assetId, AssetStatus.Loading);
    const result = this.loadAsset(asset, this.ctx, controller.signal).finally(() => {
      if (this.assetLoads.get(assetId)?.controller === controller) this.assetLoads.delete(assetId);
    });
    this.assetLoads.set(assetId, { controller, result });
    return result;
  }

  private async loadAsset(asset: AudioAsset, context: EngineContext, signal: AbortSignal): Promise<number> {
    try {
      const response = await fetch(asset.url, { signal });
      signal.throwIfAborted();
      if (!response.ok) throw new Error(`Failed to fetch audio: ${response.statusText}`);

      const bytes = await response.arrayBuffer();
      signal.throwIfAborted();
      const buffer = await context.decodeAudioData(bytes);
      signal.throwIfAborted();

      this.buffers.set(asset.id, buffer);
      this.assetStatuses.set(asset.id, AssetStatus.Loaded);
      this.events.emit(EngineEvent.AssetLoaded, {
        assetId: asset.id, duration: buffer.duration,
      } satisfies AssetLoadedEventPayload);
      return buffer.duration;
    } catch (error) {
      signal.throwIfAborted();
      this.assetStatuses.set(asset.id, AssetStatus.Error);
      this.emitError(`Failed to load asset ${asset.id}`, error as Error);
      throw error;
    }
  }

  private cancelAssetLoad(assetId: string): void {
    const load = this.assetLoads.get(assetId);
    if (!load) return;
    this.assetLoads.delete(assetId);
    this.assetStatuses.delete(assetId);
    load.controller.abort();
  }

  private cancelAssetLoads(): void {
    for (const id of this.assetLoads.keys()) this.cancelAssetLoad(id);
  }

  /**
   * Get asset status
   * @param assetId - Asset ID
   * @returns Asset status
   */
  getAssetStatus(assetId: string): AssetStatus {
    return this.assetStatuses.get(assetId) ?? AssetStatus.NotLoaded;
  }
  
  // ============================================
  // SESSION MANAGEMENT
  // ============================================
  
  /**
   * Load a session
   * @param session - Session data
   */
  loadSession(session: Session): void {
    this.installSession(session);
  }

  loadPreparedSession({ session, buffers, countIn }: PreparedTransportSession): void {
    if (!Number.isFinite(session.masterGain)) throw new RangeError('Master gain must be finite');
    const trackIds = new Set<string>();
    for (const track of session.tracks) {
      if (trackIds.has(track.id)) throw new Error(`Duplicate source ID ${track.id}`);
      trackIds.add(track.id);
      if (!Number.isFinite(track.gain) || !Number.isFinite(track.pan)) {
        throw new RangeError('Track gain and pan must be finite');
      }
      const clipIds = new Set<string>();
      for (const clip of track.clips) {
        const buffer = buffers.get(clip.assetId);
        if (!buffer) throw new Error(`Missing prepared asset ${clip.assetId}`);
        if (clipIds.has(clip.id)) throw new Error(`Duplicate clip ID ${clip.id} in source ${track.id}`);
        clipIds.add(clip.id);
        if (![clip.start, clip.in, clip.duration, clip.start + clip.duration].every(Number.isFinite) ||
            clip.start < 0 || clip.in < 0 || clip.duration <= 0 || clip.in >= buffer.duration) {
          throw new RangeError('Clip requires a finite start, buffer offset and positive duration');
        }
      }
    }
    if (countIn && (!session.tracks.some(track => track.id === countIn.trackId && track.kind === 'click') ||
        !Number.isFinite(countIn.targetSeconds) || countIn.targetSeconds < 0 ||
        !Number.isFinite(countIn.duration) || countIn.duration <= 0 || countIn.pulses.length === 0 ||
        countIn.pulses.some((pulse, index) => !Number.isFinite(pulse.seconds) || pulse.seconds < 0 ||
          pulse.seconds >= countIn.duration || (index > 0 && pulse.seconds <= countIn.pulses[index - 1].seconds)))) {
      throw new RangeError('Count-in requires a click track, a target and ordered pulses within its duration');
    }
    this.installSession(session, buffers, countIn);
  }

  private installSession(
    input: Session, prepared?: ReadonlyMap<string, AudioBuffer>, countIn?: PreparedCountIn,
  ): void {
    if (!this.graph) {
      throw new Error('Audio engine not initialized');
    }
    
    // Keep the studio's editable/persisted objects independent of the runtime mixer.
    const session = {
      masterGain: clamp(input.masterGain, 0, 2),
      tracks: input.tracks.map(track => ({
        ...track,
        gain: clamp(track.gain, 0, 2),
        pan: clamp(track.pan, -1, 1),
        clips: track.clips.map(clip => ({ ...clip })),
      })),
    };
    const wasPlaying = this.haltPlayback();
    this.resetPosition(0);
    this.cancelAssetLoads();
    const assetIds = new Set(session.tracks.flatMap(track => track.clips.map(clip => clip.assetId)));
    for (const id of new Set([...this.assets.keys(), ...this.buffers.keys(), ...this.assetStatuses.keys()])) {
      if (assetIds.has(id) && !prepared?.has(id)) continue;
      this.assets.delete(id);
      this.buffers.delete(id);
      this.assetStatuses.delete(id);
    }
    if (prepared) {
      for (const id of assetIds) {
        this.buffers.set(id, prepared.get(id)!);
        this.assetStatuses.set(id, AssetStatus.Loaded);
      }
    }
    
    // Remove graph nodes for tracks that are no longer in the session
    const incomingTrackIds = new Set(session.tracks.map((t) => t.id));
    this.session.tracks.forEach((track) => {
      if (!incomingTrackIds.has(track.id)) {
        this.graph!.removeTrack(track.id);
      }
    });

    this.session = session;
    this.countIn = countIn && { ...countIn, pulses: countIn.pulses.map(pulse => ({ ...pulse })) };
    
    // Create (or recreate) track nodes and apply initial mix values
    session.tracks.forEach((track) => {
      this.graph!.createTrack(track.id);
      this.graph!.setTrackPan(track.id, track.pan);
    });
    const mix = this.applyMixState();
    this.graph.setMasterGain(session.masterGain);
    
    // Update scheduler
    if (this.scheduler) {
      this.scheduler.updateSession(session);
    }
    
    let duration = 0;
    for (const track of session.tracks) {
      for (const clip of track.clips) duration = Math.max(duration, clip.start + clip.duration);
    }
    this.publish({ status: 'ready', position: 0, duration, loop: null, error: null, ...mix });
    this.emitHalt(wasPlaying);
    console.log(`Loaded session with ${session.tracks.length} tracks`);
  }
  
  /**
   * Get current session
   * @returns Current session
   */
  getSession(): Session {
    return this.session;
  }
  
  // ============================================
  // TRANSPORT CONTROLS
  // ============================================
  
  /**
   * Start playback
   */
  play(): Promise<boolean> {
    return this.requestPlay(true);
  }

  private requestPlay(withCountIn: boolean): Promise<boolean> {
    if (this.disposed) return Promise.reject(new Error('Audio engine disposed'));
    if (this._isPlaying) return Promise.resolve(true);
    if (this.pendingPlay) return this.pendingPlay;

    const generation = ++this.playbackGeneration;
    const previous = this.snapshot;
    const attempt = this.startPlayback(generation, withCountIn).finally(() => {
      if (this.pendingPlay === attempt) this.pendingPlay = null;
    });
    // A ready context can start synchronously and emit a State event.
    if (generation === this.playbackGeneration) {
      this.pendingPlay = attempt;
      if (!this._isPlaying && (this.snapshot.status !== 'error' || this.snapshot === previous)) {
        this.publish({ status: 'starting', position: this.currentTime, error: null });
      }
    }
    return attempt;
  }

  private async startPlayback(generation: number, withCountIn: boolean): Promise<boolean> {
    try {
      if (!this.initialized) await this.init();
      if (generation !== this.playbackGeneration) return false;
      const context = this.ctx!;
      const clock = this.clock!;
      const scheduler = this.scheduler!;
      const missing = new Set(this.session.tracks.flatMap(track => track.clips
        .filter(clip => !this.buffers.has(clip.assetId)).map(clip => clip.assetId)));
      if (context.state !== 'running' || missing.size > 0) {
        await Promise.all([
          context.state === 'running' ? undefined : context.resume(),
          ...Array.from(missing, id => this.preloadAsset(id)),
        ]);
      }
      if (generation !== this.playbackGeneration) return false;
      if (context.state !== 'running') throw new Error('Audio context is not running');

      const loop = this.snapshot.loop;
      const position = enterLoop(this.currentTime, loop);
      const countIn = this.countIn;
      const audible = countIn && this.snapshot.sources.some(source => source.id === countIn.trackId && source.audible);
      const lead = audible && withCountIn && position === countIn.targetSeconds ? countIn.duration : 0;
      const repeatLead = audible && countIn.repeat && loop?.start === countIn.targetSeconds ? countIn.duration : 0;
      clock.start(position, { loop, lead, repeatLead });
      scheduler.start(position, lead || repeatLead ? countIn : undefined);
      this.currentTime = position;
      this._isPlaying = true;
      this.startTimeUpdates();
      this.publish({ status: 'playing', position: this.getCurrentTime(), error: null });
      this.emitState(true);
      return generation === this.playbackGeneration;
    } catch (error) {
      if (generation !== this.playbackGeneration) return false;
      this.emitError('Playback failed to start', error as Error);
      throw error;
    }
  }

  /** Pause playback and invalidate pending play. */
  pause(): void {
    if (this.disposed) return;
    const wasPlaying = this.haltPlayback();
    if (wasPlaying || this.snapshot.status === 'starting') {
      this.publish({ status: 'paused', position: this.currentTime });
    }
    if (wasPlaying) this.emitState(false);
  }

  private haltPlayback(): boolean {
    this.playbackGeneration++;
    this.pendingPlay = null;
    if (!this._isPlaying) return false;

    this.scheduler?.stop();
    this.graph?.stopAllSources();
    this.currentTime = this.clock?.stop() ?? this.currentTime;
    this._isPlaying = false;
    this.stopTimeUpdates();
    return true;
  }

  private resetPosition(seconds: number): void {
    this.currentTime = seconds;
    this.clock?.reset(seconds);
    this.scheduler?.reset(seconds);
  }

  /** Stop playback and reset to start. */
  stop(): void {
    if (this.disposed) return;
    const wasPlaying = this.haltPlayback();
    if (!this.graph) {
      if (this.snapshot.status === 'starting') this.publish({ status: 'paused' });
      return;
    }

    this.resetPosition(0);
    this.publish({ status: 'ready', position: 0, error: null });
    this.emitHalt(wasPlaying);
  }

  /** Seek in source seconds, retaining the intent to play only when already playing. */
  seek(seconds: number): void {
    if (this.disposed) throw new Error('Audio engine disposed');
    if (!Number.isFinite(seconds)) throw new RangeError('Seek position must be finite');

    const wasPlaying = this.haltPlayback();
    const position = Math.max(0, seconds);
    this.resetPosition(wasPlaying ? enterLoop(position, this.snapshot.loop) : position);
    this.finishDiscontinuity(wasPlaying, this.snapshot.loop);
  }

  setLoop(loop: TransportLoop | null): void {
    if (this.disposed) throw new Error('Audio engine disposed');
    if (loop && (!Number.isFinite(loop.start) || !Number.isFinite(loop.end) ||
        loop.start < 0 || loop.end > this.snapshot.duration || loop.end <= loop.start)) {
      throw new RangeError('Loop must be a finite, positive range within the session');
    }
    if (loop && (!this.ctx || loop.end - loop.start < minimumLoopSeconds(this.ctx.sampleRate))) {
      throw new RangeError('Loop must span at least one audio render quantum');
    }

    const current = this.snapshot.loop;
    if (current?.start === loop?.start && current?.end === loop?.end) return;
    const next = loop ? Object.freeze({ start: loop.start, end: loop.end }) : null;
    const wasPlaying = this.haltPlayback();
    if (wasPlaying) this.resetPosition(next?.start ?? this.currentTime);
    this.finishDiscontinuity(wasPlaying, next);
  }

  private finishDiscontinuity(wasPlaying: boolean, loop: TransportLoop | null): void {
    const pausedStatus = this.snapshot.status === 'starting' ? 'paused' : this.snapshot.status;
    this.publish({ status: wasPlaying ? 'starting' : pausedStatus, position: this.currentTime, loop });
    if (this.emitHalt(wasPlaying) && wasPlaying) {
      void this.requestPlay(false).catch(() => { /* The engine has emitted the error. */ });
    }
  }

  /** Legacy listeners may issue another transport command synchronously. */
  private emitHalt(wasPlaying: boolean): boolean {
    const generation = this.playbackGeneration;
    if (wasPlaying) this.emitState(false);
    if (generation !== this.playbackGeneration) return false;
    this.emitTimeEvent(this.currentTime);
    return generation === this.playbackGeneration;
  }

  /**
   * Get current playback time
   * @returns Current time in seconds
   */
  getCurrentTime(): number {
    if (this._isPlaying && this.clock) {
      return this.clock.getCurrentTime();
    }
    return this.currentTime;
  }
  
  /**
   * Check if playing
   * @returns True if playing
   */
  isPlaying(): boolean {
    return this._isPlaying;
  }
  
  // ============================================
  // MIX CONTROLS
  // ============================================
  
  setTrackGain(trackId: string, gain: number): void {
    this.setTrackMix(trackId, { gain });
  }

  setTrackPan(trackId: string, pan: number): void {
    this.setTrackMix(trackId, { pan });
  }

  setTrackMute(trackId: string, mute: boolean): void {
    this.setTrackMix(trackId, { mute });
  }

  setTrackSolo(trackId: string, solo: boolean): void {
    this.setTrackMix(trackId, { solo });
  }

  /** Push a mix change into the graph without disturbing scheduled sources. */
  setTrackMix(trackId: string, { gain, pan, mute, solo }: Partial<TrackMix>): void {
    if (!this.graph) throw new Error('Audio engine not initialized');
    if ((gain !== undefined && !Number.isFinite(gain)) || (pan !== undefined && !Number.isFinite(pan))) {
      throw new RangeError('Track gain and pan must be finite');
    }
    const track = this.session.tracks.find(candidate => candidate.id === trackId);
    if (!track) return;
    track.gain = gain === undefined ? track.gain : clamp(gain, 0, 2);
    track.pan = pan === undefined ? track.pan : clamp(pan, -1, 1);
    if (track.kind === 'click' && mute !== undefined && mute !== track.mute) {
      if (mute) this.graph.stopTrackSources(trackId);
      this.scheduler?.forgetTrack(trackId);
    }
    track.mute = mute ?? track.mute;
    track.solo = solo ?? track.solo;
    this.graph.setTrackPan(trackId, track.pan);
    this.publish(this.applyMixState());
  }

  private applyMixState(): Pick<TransportSnapshot, 'masterGain' | 'sources'> {
    const hasSolo = hasAnySoloTracks(this.session.tracks);
    const sources = this.session.tracks.map(({ id, kind, gain, pan, mute, solo }) => Object.freeze({
      id, kind: kind ?? 'audio', gain, pan, mute, solo,
      audible: gain > 0 && !mute && (!hasSolo || solo),
    }));
    for (const source of sources) {
      this.graph!.setTrackGain(source.id, source.audible ? source.gain : 0);
    }
    return { masterGain: this.session.masterGain, sources: Object.freeze(sources) };
  }

  setMasterGain(gain: number): void {
    if (!this.graph) throw new Error('Audio engine not initialized');
    if (!Number.isFinite(gain)) throw new RangeError('Master gain must be finite');
    this.session.masterGain = clamp(gain, 0, 2);
    this.graph.setMasterGain(this.session.masterGain);
    this.publish({ masterGain: this.session.masterGain });
  }

  // ============================================
  // EVENTS
  // ============================================
  
  /**
   * Subscribe to an event
   * @param event - Event type
   * @param handler - Event handler
   */
  on(event: EngineEvent, handler: EventHandler): void {
    if (!this.disposed) this.events.on(event, handler);
  }
  
  /**
   * Unsubscribe from an event
   * @param event - Event type
   * @param handler - Event handler
   */
  off(event: EngineEvent, handler: EventHandler): void {
    this.events.off(event, handler);
  }
  
  // ============================================
  // PRIVATE METHODS
  // ============================================
  
  private startTimeUpdates(): void {
    if (this.timeUpdateInterval !== null) {
      return;
    }
    
    this.timeUpdateInterval = window.setInterval(() => {
      if (this._isPlaying && this.clock) {
        const time = this.clock.getCurrentTime();
        this.emitTime(time);
      }
    }, this.timeUpdateRate);
  }
  
  private stopTimeUpdates(): void {
    if (this.timeUpdateInterval !== null) {
      clearInterval(this.timeUpdateInterval);
      this.timeUpdateInterval = null;
    }
  }
  
  private emitTime(time: number): void {
    this.publish({ position: time });
    this.emitTimeEvent(time);
  }

  private emitTimeEvent(time: number): void {
    this.events.emit(EngineEvent.Time, {
      currentTime: time,
    } as TimeEventPayload);
  }
  
  private emitState(isPlaying: boolean): void {
    this.events.emit(EngineEvent.State, {
      isPlaying,
    } as StateEventPayload);
  }
  
  private emitError(message: string, error?: Error): void {
    this.publish({ status: this._isPlaying ? 'playing' : 'error', error: message });
    this.events.emit(EngineEvent.Error, {
      message,
      error,
    } as ErrorEventPayload);
    console.error(message, error);
  }
}
