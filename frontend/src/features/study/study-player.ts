import { AudioEngine, type PreparedTransportSession } from '../audio-engine/core';
import { minimumLoopSeconds } from '../audio-engine/core/clock';
import { createAudition, pianoBank, type PianoBank } from './piano-sound';
import { prepareStudySource } from './player-source';
import type { PhraseRange, Song } from './song';

export type StudyAudioSource = 'recording' | 'midi';

export const initialPlayerSnapshot = {
  position: 0,
  playing: false,
  starting: false,
  error: null as string | null,
  volume: .8,
  loop: false,
  phrase: null as PhraseRange | null,
  source: 'midi' as StudyAudioSource,
};

export function initialStudySnapshot(song: Song): typeof initialPlayerSnapshot {
  return { ...initialPlayerSnapshot, source: song.kind === 'audio' ? 'recording' : 'midi' };
}

type PlayerSnapshot = typeof initialPlayerSnapshot;

export class StudyPlayer {
  private readonly engine: AudioEngine;
  private readonly unsubscribe: () => void;
  private readonly abort = new AbortController();
  private context: AudioContext | null = null;
  private bank: PianoBank | null = null;
  private auditionOutput: ReturnType<typeof createAudition> | null = null;
  private snapshot: PlayerSnapshot;
  private listeners = new Set<() => void>();
  private preparation: Promise<PreparedTransportSession> | null = null;
  private loaded = false;
  private playAttempt = 0;
  private auditionAttempt = 0;
  private frame: number | undefined;

  constructor(private readonly song: Song, createContext = () => new AudioContext()) {
    this.snapshot = initialStudySnapshot(song);
    this.engine = new AudioEngine(() => {
      this.context = createContext();
      this.bank = pianoBank(this.context);
      return this.context;
    });
    this.unsubscribe = this.engine.subscribe(this.sync);
  }

  getSnapshot = (): PlayerSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private update(patch: Partial<PlayerSnapshot>): void {
    if (this.abort.signal.aborted) return;
    const current = this.snapshot;
    if ((Object.keys(patch) as (keyof PlayerSnapshot)[]).every(key => patch[key] === current[key])) return;
    this.snapshot = { ...current, ...patch };
    for (const listener of this.listeners) listener();
  }

  private sync = (): void => {
    if (!this.loaded || this.abort.signal.aborted) return;
    const engine = this.engine.getSnapshot();
    let playing = engine.status === 'playing';
    const position = this.clampPosition(this.engine.getCurrentTime());
    if (playing && !engine.loop && position >= this.song.duration) {
      this.engine.pause();
      this.engine.seek(this.song.duration);
      playing = false;
    }
    this.update({
      position, playing,
      ...(playing || engine.status === 'interrupted'
        ? { starting: false }
        : {}),
      ...(engine.status === 'interrupted'
        ? { error: 'Audio playback was interrupted. Press play to resume.' }
        : engine.error ? { error: engine.error } : {}),
    });
    if (playing && this.frame === undefined && typeof requestAnimationFrame === 'function') {
      this.frame = requestAnimationFrame(() => {
        this.frame = undefined;
        this.sync();
      });
    } else if (!playing) {
      this.cancelFrame();
    }
  };

  private cancelFrame(): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }

  private clampPosition(position: number): number {
    return Math.min(this.song.duration, Math.max(0, position));
  }

  private prepare(): Promise<PreparedTransportSession> {
    this.preparation ??= this.engine.init()
      .then(() => {
        this.abort.signal.throwIfAborted();
        return prepareStudySource(this.song, this.context!, this.bank!, this.abort.signal);
      })
      .catch(error => {
        this.preparation = null;
        throw error;
      });
    return this.preparation;
  }

  private async start(restartAtEnd = false): Promise<void> {
    const attempt = ++this.playAttempt;
    this.stopAudition();
    this.update({
      position: restartAtEnd && this.snapshot.position >= this.song.duration ? 0 : this.snapshot.position,
      starting: true, error: null,
    });
    try {
      if (!this.loaded) {
        const prepared = await this.prepare();
        if (attempt !== this.playAttempt) return;
        this.engine.loadPreparedSession(prepared);
        this.loaded = true;
        this.preparation = null;
        this.engine.setMasterGain(this.snapshot.volume);
        this.applySource();
        this.applyLoop();
      }
      this.engine.seek(this.snapshot.position);
      if (this.snapshot.position < this.song.duration || this.snapshot.loop) await this.engine.play();
    } catch (error) {
      if (attempt !== this.playAttempt) return;
      this.update({ error: error instanceof Error ? error.message : 'Couldn’t play this file.' });
    } finally {
      if (attempt === this.playAttempt) {
        this.update({ starting: false });
        this.sync();
      }
    }
  }

  toggle = (): void => {
    if (this.abort.signal.aborted) return;
    if (this.snapshot.playing || this.snapshot.starting) this.pause();
    else void this.start(true);
  };

  pause = (): void => {
    this.playAttempt++;
    this.engine.pause();
    this.stopAudition();
    this.update({ playing: false, starting: false });
    this.sync();
  };

  seek = (seconds: number): void => {
    if (!Number.isFinite(seconds) || this.abort.signal.aborted) return;
    const position = this.clampPosition(seconds);
    this.update({ position });
    if (!this.loaded) return;
    this.engine.seek(position);
    // Seeking invalidates a pending engine resume. Resume the requested play from the new position.
    if (this.snapshot.starting) void this.start();
    else this.sync();
  };

  setVolume = (value: number): void => {
    if (!Number.isFinite(value) || this.abort.signal.aborted) return;
    const volume = Math.min(1, Math.max(0, value));
    this.update({ volume });
    if (this.loaded) this.engine.setMasterGain(volume);
    this.auditionOutput?.setVolume(volume);
  };

  private applySource(): void {
    const active = this.snapshot.source;
    const sources = this.engine.getSnapshot().sources;
    for (const source of sources) {
      if (source.kind !== active && !source.mute) this.engine.setTrackMix(source.id, { mute: true });
    }
    for (const source of sources) {
      if (source.kind === active && source.mute) this.engine.setTrackMix(source.id, { mute: false });
    }
  }

  setSource = (source: StudyAudioSource): void => {
    if (this.abort.signal.aborted || this.song.kind !== 'audio' || !this.song.notes.length ||
        source === this.snapshot.source) return;
    this.update({ source });
    if (this.loaded) this.applySource();
  };

  private applyLoop(): void {
    const end = Math.min(this.song.duration, this.engine.getSnapshot().duration);
    const range = this.snapshot.phrase;
    const start = range?.start ?? 0;
    const finish = Math.min(end, range?.end ?? end);
    if (this.snapshot.loop && finish - start >= minimumLoopSeconds(this.context!.sampleRate)) {
      this.engine.setLoop({ start, end: finish });
    } else {
      this.engine.setLoop(null);
      this.update({ loop: false });
    }
  }

  setPhrase = (phrase: PhraseRange | null): void => {
    if (this.abort.signal.aborted) return;
    if (phrase && (!Number.isFinite(phrase.start) || !Number.isFinite(phrase.end) ||
        phrase.start < 0 || phrase.end > this.song.duration || phrase.end - phrase.start < 0.05)) return;
    this.update({ phrase });
    if (this.loaded && this.snapshot.loop) this.refreshLoop();
  };

  auditionPhrase = (): void => {
    const phrase = this.snapshot.phrase;
    if (!phrase || this.abort.signal.aborted) return;
    this.pause();
    this.update({ loop: true });
    if (this.loaded) this.applyLoop();
    this.seek(phrase.start);
    void this.start();
  };

  toggleLoop = (): void => {
    if (this.abort.signal.aborted) return;
    const loop = !this.snapshot.loop;
    this.update({ loop });
    if (this.loaded) this.refreshLoop();
  };

  private refreshLoop(): void {
    const resume = this.snapshot.playing || this.snapshot.starting;
    const position = this.clampPosition(this.engine.getCurrentTime());
    if (resume) this.pause();
    this.applyLoop();
    this.seek(position);
    if (resume) void this.start();
  }

  private stopAudition(): void {
    this.auditionAttempt++;
    this.auditionOutput?.stop();
  }

  audition = (pitches: number[]): void => {
    if (!pitches.length || this.snapshot.playing || this.snapshot.starting || this.abort.signal.aborted) return;
    const attempt = ++this.auditionAttempt;
    void this.engine.init().then(async () => {
      if (attempt !== this.auditionAttempt) return;
      const context = this.context!;
      if (context.state !== 'running') await context.resume();
      if (attempt !== this.auditionAttempt) return;
      this.auditionOutput ??= createAudition(context, this.bank!);
      this.auditionOutput.setVolume(this.snapshot.volume);
      this.auditionOutput.play(pitches);
    }).catch(() => {
      if (attempt === this.auditionAttempt) this.update({ error: 'Couldn’t audition the piano.' });
    });
  };

  dispose(): void {
    this.abort.abort();
    this.playAttempt++;
    this.stopAudition();
    this.cancelFrame();
    this.unsubscribe();
    this.listeners.clear();
    this.auditionOutput?.dispose();
    this.auditionOutput = null;
    this.engine.dispose();
    this.preparation = null;
    this.context = null;
    this.bank = null;
  }
}
