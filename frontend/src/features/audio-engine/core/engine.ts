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
import { Clock } from './clock';
import { AudioGraph } from './graph';
import { Scheduler } from './scheduler';
import { clamp } from './utils';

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
export class AudioEngine {
  // Audio context and components
  private ctx: AudioContext | null = null;
  private graph: AudioGraph | null = null;
  private clock: Clock | null = null;
  private scheduler: Scheduler | null = null;
  private events: EventEmitter;
  
  // State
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
  
  constructor() {
    this.events = new EventEmitter();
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
      const context = new AudioContext();
      this.ctx = context;
      if (context.state !== 'running') await context.resume();
      if (this.disposed) throw new Error('Audio engine disposed');
      if (context.state !== 'running') throw new Error('Audio context is not running');

      this.graph = new AudioGraph(context);
      this.clock = new Clock(context);
      this.scheduler = new Scheduler(context, this.graph, this.clock, this.session, this.buffers);
      context.addEventListener('statechange', this.handleContextState);
      this.initialized = true;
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
    this.pause();
    this.cancelAssetLoads();
    this.releaseContext();
    this.assets.clear();
    this.buffers.clear();
    this.assetStatuses.clear();
    this.session = { tracks: [], masterGain: 1 };
    this.currentTime = 0;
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
    const wasPlaying = this._isPlaying;
    this.pause();
    if (wasPlaying) this.emitTime(this.currentTime);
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
    const asset = this.assets.get(assetId);
    if (!asset) throw new Error(`Asset ${assetId} not found`);

    const buffer = this.buffers.get(assetId);
    if (buffer) return buffer.duration;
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

  private async loadAsset(asset: AudioAsset, context: AudioContext, signal: AbortSignal): Promise<number> {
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
    if (!this.graph) {
      throw new Error('Audio engine not initialized');
    }
    
    this.stop();
    this.cancelAssetLoads();
    const assetIds = new Set(session.tracks.flatMap(track => track.clips.map(clip => clip.assetId)));
    for (const id of this.assets.keys()) {
      if (assetIds.has(id)) continue;
      this.assets.delete(id);
      this.buffers.delete(id);
      this.assetStatuses.delete(id);
    }
    
    // Remove graph nodes for tracks that are no longer in the session
    const incomingTrackIds = new Set(session.tracks.map((t) => t.id));
    this.session.tracks.forEach((track) => {
      if (!incomingTrackIds.has(track.id)) {
        this.graph!.removeTrack(track.id);
      }
    });

    this.session = session;
    
    // Create (or recreate) track nodes and apply initial mix values
    session.tracks.forEach((track) => {
      this.graph!.createTrack(track.id);
      this.graph!.setTrackPan(track.id, track.pan);
    });
    this._applyMixState();
    
    // Set master gain
    this.graph.setMasterGain(session.masterGain);
    
    // Update scheduler
    if (this.scheduler) {
      this.scheduler.updateSession(session);
    }
    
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
    if (this._isPlaying) return Promise.resolve(true);
    if (this.pendingPlay) return this.pendingPlay;

    const generation = ++this.playbackGeneration;
    const attempt = this.startPlayback(generation).finally(() => {
      if (this.pendingPlay === attempt) this.pendingPlay = null;
    });
    // A ready context can start synchronously and emit a State event.
    if (generation === this.playbackGeneration) this.pendingPlay = attempt;
    return attempt;
  }

  private async startPlayback(generation: number): Promise<boolean> {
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

      clock.start(this.currentTime);
      scheduler.start(this.currentTime);
      this._isPlaying = true;
      this.startTimeUpdates();
      this.emitState(true);
      return true;
    } catch (error) {
      if (generation !== this.playbackGeneration) return false;
      this.emitError('Playback failed to start', error as Error);
      throw error;
    }
  }

  /** Pause playback and invalidate pending play. */
  pause(): void {
    this.playbackGeneration++;
    this.pendingPlay = null;
    if (!this._isPlaying) {
      return;
    }
    
    if (!this.clock || !this.scheduler || !this.graph) {
      return;
    }
    
    // Stop scheduler
    this.scheduler.stop();
    
    // Stop all audio sources
    this.graph.stopAllSources();
    
    // Update current time from clock
    this.currentTime = this.clock.stop();
    
    // Update state
    this._isPlaying = false;
    this.stopTimeUpdates();
    this.emitState(false);
    
    console.log(`Playback paused at ${this.currentTime}s`);
  }
  
  /**
   * Stop playback and reset to start
   */
  stop(): void {
    this.pause();
    if (!this.graph) return;
    
    // Reset to start
    this.currentTime = 0;
    
    if (this.clock) {
      this.clock.reset(0);
    }
    
    if (this.scheduler) {
      this.scheduler.reset(0);
    }
    
    this.emitTime(0);
    
    console.log('Playback stopped');
  }
  
  /**
   * Seek to a specific time
   * @param seconds - Time in seconds
   */
  seek(seconds: number): void {
    if (this.disposed) throw new Error('Audio engine disposed');
    const wasPlaying = this._isPlaying;
    
    this.pause();
    
    // Update time
    this.currentTime = Math.max(0, seconds);
    
    // Reset clock and scheduler
    this.clock?.reset(this.currentTime);
    this.scheduler?.reset(this.currentTime);
    
    // Emit time update
    this.emitTime(this.currentTime);
    
    // Resume if was playing
    if (wasPlaying) {
      void this.play().catch(() => { /* The engine has emitted the error. */ });
    }
    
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
  
  /**
   * Set track gain
   * @param trackId - Track ID
   * @param gain - Gain value (0.0 to 2.0)
   */
  setTrackGain(trackId: string, gain: number): void {
    if (!this.graph) {
      throw new Error('Audio engine not initialized');
    }
    
    // Update session
    const track = this.session.tracks.find((t) => t.id === trackId);
    if (track) {
      track.gain = clamp(gain, 0, 2);
      this._applyMixState();
    }
  }
  
  /**
   * Set track pan
   * @param trackId - Track ID
   * @param pan - Pan value (-1.0 to 1.0)
   */
  setTrackPan(trackId: string, pan: number): void {
    if (!this.graph) {
      throw new Error('Audio engine not initialized');
    }
    
    this.graph.setTrackPan(trackId, pan);
    
    // Update session
    const track = this.session.tracks.find((t) => t.id === trackId);
    if (track) {
      track.pan = clamp(pan, -1, 1);
    }
  }
  
  /**
   * Set track mute — applies immediately to the gain graph without interrupting playback.
   */
  setTrackMute(trackId: string, muted: boolean): void {
    if (!this.graph) {
      throw new Error('Audio engine not initialized');
    }
    const track = this.session.tracks.find((t) => t.id === trackId);
    if (!track) return;

    track.mute = muted;
    this._applyMixState();
  }
  
  /**
   * Set track solo — applies immediately to the gain graph without interrupting playback.
   * When any track is soloed, all non-soloed tracks are silenced.
   */
  setTrackSolo(trackId: string, solo: boolean): void {
    if (!this.graph) {
      throw new Error('Audio engine not initialized');
    }
    const track = this.session.tracks.find((t) => t.id === trackId);
    if (!track) return;

    track.solo = solo;
    this._applyMixState();
  }

  /**
   * Recompute effective gain for every track based on mute/solo state and push
   * to the audio graph. Called after any mute/solo change.
   */
  private _applyMixState(): void {
    const hasSolo = this.session.tracks.some((t) => t.solo);
    this.session.tracks.forEach((track) => {
      const silenced = track.mute || (hasSolo && !track.solo);
      this.graph!.setTrackGain(track.id, silenced ? 0 : track.gain);
    });
  }
  
  /**
   * Set master gain
   * @param gain - Gain value (0.0 to 2.0)
   */
  setMasterGain(gain: number): void {
    if (!this.graph) {
      throw new Error('Audio engine not initialized');
    }
    
    this.graph.setMasterGain(gain);
    this.session.masterGain = clamp(gain, 0, 2);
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
    this.events.emit(EngineEvent.Error, {
      message,
      error,
    } as ErrorEventPayload);
    console.error(message, error);
  }
}
