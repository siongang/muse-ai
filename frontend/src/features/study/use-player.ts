'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { initialLoopRange } from '@/session/loop-range';
import type { PhraseRange, Song } from '@/session/song';
import { initialPlayerSnapshot, initialStudySnapshot, StudyPlayer, type PianoSound, type StudyAudioSource } from './study-player';

const SOUND_PREFERENCE = 'musicai.study.pianoSound';

export function usePlayer(song: Song, { waveform = false, adjustableLoop = false } = {}) {
  const player = useRef<StudyPlayer | null>(null);
  const volumeRef = useRef(initialPlayerSnapshot.volume);
  const [volume, setPreferredVolume] = useState(initialPlayerSnapshot.volume);
  // A completed retry can create a new player for the same source ID.
  const { songToken, initialPhrase } = useMemo(() => ({
    songToken: Symbol(song.id),
    initialPhrase: adjustableLoop ? initialLoopRange(song) : null,
  }), [song, adjustableLoop]);
  const [view, setView] = useState<{ songToken: symbol; snapshot: typeof initialPlayerSnapshot } | null>(null);

  useEffect(() => {
    const session = new StudyPlayer(song);
    player.current = session;
    session.setVolume(volumeRef.current);
    session.setPhrase(initialPhrase);
    const unsubscribe = session.subscribe(() => setView({ songToken, snapshot: session.getSnapshot() }));
    try {
      if (localStorage.getItem(SOUND_PREFERENCE) === 'acoustic') void session.setPianoSound('acoustic');
    } catch {
      // Playback remains available if browser storage is disabled.
    }
    return () => {
      player.current = null;
      unsubscribe();
      session.dispose();
    };
  }, [song, songToken, initialPhrase]);

  useEffect(() => {
    if (waveform) void player.current?.prepareWaveform();
  }, [songToken, waveform]);

  const toggle = useCallback(() => player.current?.toggle(), []);
  const pause = useCallback(() => player.current?.pause(), []);
  const seek = useCallback((seconds: number) => player.current?.seek(seconds), []);
  const setVolume = useCallback((value: number) => {
    if (!Number.isFinite(value)) return;
    const next = Math.min(1, Math.max(0, value));
    volumeRef.current = next;
    setPreferredVolume(next);
    player.current?.setVolume(next);
  }, []);
  const setSource = useCallback((source: StudyAudioSource) => player.current?.setSource(source), []);
  const setPianoSound = useCallback(async (sound: PianoSound) => {
    const session = player.current;
    if (!session || !await session.setPianoSound(sound) || player.current !== session) return;
    try {
      localStorage.setItem(SOUND_PREFERENCE, sound);
    } catch {
      // The sound still applies to the current player.
    }
  }, []);
  const toggleLoop = useCallback(() => player.current?.toggleLoop(), []);
  const setPhrase = useCallback((phrase: PhraseRange | null) => player.current?.setPhrase(phrase), []);
  const auditionPhrase = useCallback(() => player.current?.auditionPhrase(), []);
  const audition = useCallback((pitches: number[]) => player.current?.audition(pitches), []);

  return {
    ...(view?.songToken === songToken ? view.snapshot : { ...initialStudySnapshot(song), phrase: initialPhrase }),
    toggle, pause, seek, volume, setVolume, setSource, setPianoSound, toggleLoop, setPhrase, auditionPhrase, audition,
  };
}
