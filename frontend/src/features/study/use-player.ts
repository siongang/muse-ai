'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PhraseRange, Song } from './song';
import { initialPlayerSnapshot, initialStudySnapshot, StudyPlayer, type StudyAudioSource } from './study-player';

export function usePlayer(song: Song) {
  const player = useRef<StudyPlayer | null>(null);
  const volumeRef = useRef(initialPlayerSnapshot.volume);
  const [volume, setPreferredVolume] = useState(initialPlayerSnapshot.volume);
  // A completed retry can create a new player for the same source ID.
  const songToken = useMemo(() => Symbol(song.id), [song]);
  const [view, setView] = useState<{ songToken: symbol; snapshot: typeof initialPlayerSnapshot } | null>(null);

  useEffect(() => {
    const session = new StudyPlayer(song);
    player.current = session;
    session.setVolume(volumeRef.current);
    const unsubscribe = session.subscribe(() => setView({ songToken, snapshot: session.getSnapshot() }));
    return () => {
      player.current = null;
      unsubscribe();
      session.dispose();
    };
  }, [song, songToken]);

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
  const toggleLoop = useCallback(() => player.current?.toggleLoop(), []);
  const setPhrase = useCallback((phrase: PhraseRange | null) => player.current?.setPhrase(phrase), []);
  const auditionPhrase = useCallback(() => player.current?.auditionPhrase(), []);
  const audition = useCallback((pitches: number[]) => player.current?.audition(pitches), []);

  return {
    ...(view?.songToken === songToken ? view.snapshot : initialStudySnapshot(song)),
    toggle, pause, seek, volume, setVolume, setSource, toggleLoop, setPhrase, auditionPhrase, audition,
  };
}
