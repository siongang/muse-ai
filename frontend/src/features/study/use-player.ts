'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Song } from './song';
import { initialPlayerSnapshot, initialStudySnapshot, StudyPlayer, type StudyAudioSource } from './study-player';

export function usePlayer(song: Song) {
  const player = useRef<StudyPlayer | null>(null);
  const volumeRef = useRef(initialPlayerSnapshot.volume);
  const [volume, setPreferredVolume] = useState(initialPlayerSnapshot.volume);
  const [view, setView] = useState<{ songId: string; snapshot: typeof initialPlayerSnapshot } | null>(null);

  useEffect(() => {
    const session = new StudyPlayer(song);
    player.current = session;
    session.setVolume(volumeRef.current);
    const unsubscribe = session.subscribe(() => setView({ songId: song.id, snapshot: session.getSnapshot() }));
    return () => {
      player.current = null;
      unsubscribe();
      session.dispose();
    };
  }, [song]);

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
  const audition = useCallback((pitches: number[]) => player.current?.audition(pitches), []);

  return {
    ...(view?.songId === song.id ? view.snapshot : initialStudySnapshot(song)),
    toggle, pause, seek, volume, setVolume, setSource, toggleLoop, audition,
  };
}
