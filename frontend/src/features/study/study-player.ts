import { AudioEngine, type PreparedTransportSession } from '../audio-engine/core';
import { MIN_LOOP_SECONDS } from '@/session/loop-range';
import { enterLoop, minimumLoopSeconds } from '../audio-engine/core/clock';
import { loadAcousticPiano, type AcousticPianoBank } from '../audio-engine/adapters/acoustic-piano';
import { createAudition, pianoBank, type PianoBank } from './piano-sound';
import { decodeRecording, prepareStudySource } from './player-source';
import type { PianoSound, PlaybackSource as StudyAudioSource } from '@/session/player';
import type { PhraseRange, Song } from '@/session/song';
import { measureWaveform, type Waveform } from '@/session/waveform';

export type { PianoSound, StudyAudioSource };

const acousticLoadTimeoutMs = 30_000;

export const initialPlayerSnapshot = {
  position: 0,
  playing: false,
  starting: false,
  error: null as string | null,
  volume: .8,
  loop: false,
  phrase: null as PhraseRange | null,
  source: 'midi' as StudyAudioSource,
  waveform: undefined as Waveform | undefined,
  pianoSound: 'electric' as PianoSound,
  soundLoading: false,
  soundError: null as string | null,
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
  private readonly preparations = new Map<PianoSound, Promise<PreparedTransportSession>>();
  private readonly ready = new Map<PianoSound, PreparedTransportSession>();
  private acoustic: AcousticPianoBank | null = null;
  private acousticPreparation: Promise<void> | null = null;
  private recording: Promise<AudioBuffer> | null = null;
  private installedSound: PianoSound = 'electric';
  private soundAttempt = 0;
  private loaded = false;
  private playAttempt = 0;
  private auditionAttempt = 0;
  private frame: number | undefined;

  constructor(
    private readonly song: Song,
    createContext = () => new AudioContext(),
    private readonly loadAcoustic = loadAcousticPiano,
  ) {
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

  private bankForSound(sound: PianoSound, electric: PianoBank): PianoBank {
    const acoustic = sound === 'acoustic' ? this.acoustic : null;
    return acoustic ? { get: (pitch, bright, held) => acoustic.get(pitch) ?? electric.get(pitch, bright, held) } : electric;
  }

  private async prepareAcoustic(): Promise<void> {
    if (this.acoustic) return;
    if (!this.acousticPreparation) {
      const context = this.context ?? new OfflineAudioContext(1, 1, 48_000);
      const signal = AbortSignal.any([this.abort.signal, AbortSignal.timeout(acousticLoadTimeoutMs)]);
      this.acousticPreparation = this.loadAcoustic(context, signal).then(acoustic => {
        signal.throwIfAborted();
        this.acoustic = acoustic;
      }).finally(() => {
        this.acousticPreparation = null;
      });
    }
    await this.acousticPreparation;
  }

  private loadRecording(context: BaseAudioContext): Promise<AudioBuffer> {
    this.recording ??= decodeRecording(this.song, context, this.abort.signal).catch(error => {
      this.recording = null;
      throw error;
    });
    return this.recording;
  }

  async prepareWaveform(): Promise<void> {
    const { signal } = this.abort;
    const state = this.snapshot.waveform?.state;
    if (signal.aborted || this.song.kind !== 'audio' || state === 'ready' || state === 'loading') return;
    if (!this.song.audio && !this.song.audioUrl) {
      this.update({ waveform: { state: 'unavailable' } });
      return;
    }
    this.update({ waveform: { state: 'loading' } });
    // A Strict Mode remount can dispose this session before the first request.
    await Promise.resolve();
    if (signal.aborted) return;
    try {
      const buffer = await this.loadRecording(this.context ?? new OfflineAudioContext(1, 1, 48_000));
      this.update({ waveform: await measureWaveform(buffer, signal) });
    } catch {
      this.update({ waveform: { state: 'unavailable' } });
    }
  }

  private prepare(sound: PianoSound, context: BaseAudioContext): Promise<PreparedTransportSession> {
    const pending = this.preparations.get(sound);
    if (pending) return pending;
    const signal = this.abort.signal;
    const preparation = Promise.resolve().then(async () => {
      signal.throwIfAborted();
      const bank = this.bankForSound(sound, this.bank ?? pianoBank(context));
      const session = await prepareStudySource(this.song, context, bank, signal, () => this.loadRecording(context));
      signal.throwIfAborted();
      // A failed preview fetch can recover when Play retries the recording.
      if (this.snapshot.waveform?.state === 'unavailable') void this.prepareWaveform();
      this.ready.set(sound, session);
      return session;
    }).catch(error => {
      this.preparations.delete(sound);
      throw error;
    });
    this.preparations.set(sound, preparation);
    return preparation;
  }

  private install(prepared: PreparedTransportSession, sound: PianoSound): void {
    this.engine.loadPreparedSession(prepared);
    this.loaded = true;
    this.installedSound = sound;
    this.engine.setMasterGain(this.snapshot.volume);
    this.applySource();
    this.applyLoop();
  }

  setPianoSound = async (sound: PianoSound): Promise<boolean> => {
    if (this.abort.signal.aborted || !this.song.notes.length) return false;
    const attempt = ++this.soundAttempt;
    if (sound === this.snapshot.pianoSound) {
      this.update({ soundLoading: false, soundError: null });
      return true;
    }
    this.update({ soundLoading: true, soundError: null });
    try {
      // Restoring a remembered sound only needs the bank until playback starts.
      if (sound === 'acoustic') await this.prepareAcoustic();
      if (attempt !== this.soundAttempt || this.abort.signal.aborted) return false;
      const prepared = this.loaded ? await this.prepare(sound, this.context!) : null;
      if (attempt !== this.soundAttempt || this.abort.signal.aborted) return false;
      this.stopAudition();
      this.auditionOutput?.dispose();
      this.auditionOutput = null;
      this.update({ pianoSound: sound, soundLoading: false });
      if (prepared && this.snapshot.source === 'midi') this.swapSound(prepared, sound);
      return true;
    } catch {
      if (attempt === this.soundAttempt) {
        this.update({ soundLoading: false, soundError: 'Couldn’t load the piano sound. Try selecting it again.' });
      }
      return false;
    }
  };

  private swapSound(prepared: PreparedTransportSession, sound: PianoSound): void {
    const position = this.clampPosition(this.engine.getCurrentTime());
    const resume = this.snapshot.playing || this.snapshot.starting;
    this.playAttempt++;
    this.install(prepared, sound);
    this.engine.seek(position);
    this.update({ position });
    if (resume) void this.start();
    else this.sync();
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
        await this.engine.init();
        if (attempt !== this.playAttempt) return;
        let sound: PianoSound;
        let prepared: PreparedTransportSession;
        do {
          sound = this.snapshot.pianoSound;
          prepared = await this.prepare(sound, this.context!);
          if (attempt !== this.playAttempt) return;
        } while (sound !== this.snapshot.pianoSound);
        this.install(prepared, sound);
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
    if (!this.loaded) return;
    const sound = this.snapshot.pianoSound;
    const prepared = this.ready.get(sound);
    if (source === 'midi' && sound !== this.installedSound && prepared) this.swapSound(prepared, sound);
    else this.applySource();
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
        phrase.start < 0 || phrase.end > this.song.duration ||
        phrase.end - phrase.start + Number.EPSILON * phrase.end < MIN_LOOP_SECONDS)) return;
    const previous = this.snapshot.phrase;
    if (previous?.start === phrase?.start && previous?.end === phrase?.end) return;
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
    if (this.loaded) this.refreshLoop(loop);
    else if (loop) this.update({ position: enterLoop(this.snapshot.position, this.snapshot.phrase) });
  };

  private refreshLoop(arming = false): void {
    const resume = this.snapshot.playing || this.snapshot.starting;
    const position = this.clampPosition(this.engine.getCurrentTime());
    if (resume) this.pause();
    this.applyLoop();
    // Arming cues a paused cursor outside the range. Editing a paused range
    // leaves that cursor untouched until the clock enters the loop on Play.
    this.seek(arming ? enterLoop(position, this.snapshot.phrase) : position);
    if (resume) void this.start();
  }

  private stopAudition(): void {
    this.auditionAttempt++;
    this.auditionOutput?.stop();
  }

  audition = (pitches: number[]): void => {
    if (!pitches.length || this.abort.signal.aborted) return;
    const attempt = ++this.auditionAttempt;
    void this.engine.init().then(async () => {
      if (attempt !== this.auditionAttempt) return;
      const context = this.context!;
      if (context.state !== 'running') await context.resume();
      if (attempt !== this.auditionAttempt) return;
      this.auditionOutput ??= createAudition(context, this.bankForSound(this.snapshot.pianoSound, this.bank!));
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
    this.preparations.clear();
    this.ready.clear();
    this.recording = null;
    this.acoustic = null;
    this.context = null;
    this.bank = null;
  }
}
