/**
 * Audio Engine Demo Component
 *
 * Demonstrates audio engine functionality with uploaded audio files.
 */

"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useParams } from "next/navigation";
import {
  AudioEngine,
  Session,
  Track,
  EngineEvent,
  AudioAsset,
  type ErrorEventPayload,
  type StateEventPayload,
  type TimeEventPayload,
} from "@/features/audio-engine/core";
import { useObjectTreeStore } from "@/features/object-tree/store/object-tree-store";
import { isAudioObject, type AudioObject } from "@/types";
import {
  type AudioSessionListItem,
  type AudioSessionResponse,
} from "@/api-client/types";
import { AudioViewer } from "@/features/tracks/components/AudioViewer";
import { AudioEngineProvider } from "@/features/audio-engine/context/AudioEngineContext";

import { getTrackStructureKey, syncSessionWithAudioObjects } from "./studio-session";

export function AudioEngineDemo() {
  const params = useParams();
  const projectId = typeof params?.id === "string" ? params.id : null;

  return <AudioEngineProject key={projectId} projectId={projectId} />;
}

function AudioEngineProject({ projectId }: { projectId: string | null }) {
  const { objects, removeObject } = useObjectTreeStore();
  const audioObjects = useMemo(() => Object.values(objects)
    .filter((object): object is AudioObject => object.parentId === null && isAudioObject(object))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()), [objects]);

  const [engine, setEngine] = useState<AudioEngine | null>(null);
  const [decodedDurations, setDecodedDurations] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [storedSession, setSession] = useState<Session>({ tracks: [], masterGain: 1.0 });
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [loadingSession, setLoadingSession] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const session = useMemo(
    () => loadingSession ? storedSession : syncSessionWithAudioObjects(storedSession, audioObjects, decodedDurations),
    [storedSession, audioObjects, loadingSession, decodedDurations]
  );

  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const playRequest = useRef(0);
  const activeEngine = useRef<AudioEngine | null>(null);
  const trackStructureKeyRef = useRef(getTrackStructureKey({ tracks: [], masterGain: 1 }));

  useEffect(() => {
    if (!projectId) return;

    const loadSession = async () => {
      try {
        const response = await fetch(`/api/projects/${projectId}/sessions?limit=1`);
        if (!response.ok) {
          throw new Error("Failed to load sessions");
        }

        const sessions = (await response.json()) as AudioSessionListItem[];
        if (sessions.length === 0) {
          return;
        }

        const latestSession = sessions[0];
        const sessionResponse = await fetch(`/api/projects/${projectId}/sessions/${latestSession.id}`);
        if (!sessionResponse.ok) {
          throw new Error("Failed to load session details");
        }

        const sessionData = (await sessionResponse.json()) as AudioSessionResponse;
        const loadedSession: Session = {
          tracks: sessionData.tracks.map((track) => ({
            id: track.id,
            name: track.name,
            clips: track.clips.map((clip) => ({
              id: clip.id,
              assetId: clip.assetId,
              start: clip.start,
              in: clip.in,
              duration: clip.duration,
              playbackRate: clip.playbackRate || 1.0,
            })),
            gain: track.gain,
            pan: track.pan,
            mute: track.mute,
            solo: track.solo,
          })),
          masterGain: sessionData.master_gain,
        };

        setSession(loadedSession);
        setSessionId(latestSession.id);
      } catch (loadError) {
        console.error("Failed to load session:", loadError);
      } finally {
        setLoadingSession(false);
      }
    };

    loadSession();
  }, [projectId]);

  useEffect(() => {
    const audioEngine = new AudioEngine();
    activeEngine.current = audioEngine;
    // The effect owns the engine, including React's setup/cleanup replay.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEngine(audioEngine);

    audioEngine.on(EngineEvent.Time, (payload: TimeEventPayload) => {
      setCurrentTime(payload.currentTime);
    });

    audioEngine.on(EngineEvent.State, (payload: StateEventPayload) => {
      setIsPlaying(payload.isPlaying);
    });

    audioEngine.on(EngineEvent.Error, (payload: ErrorEventPayload) => {
      setError(payload.message);
    });

    return () => {
      activeEngine.current = null;
      audioEngine.dispose();
    };
  }, []);

  const initializeAudioContext = useCallback(async (): Promise<boolean> => {
    if (!engine) return false;
    if (isInitialized) return true;

    try {
      await engine.init();
      if (activeEngine.current !== engine) return false;
      if (getTrackStructureKey(session) !== trackStructureKeyRef.current) {
        trackStructureKeyRef.current = getTrackStructureKey(session);
        engine.loadSession(session);
      }
      setIsInitialized(true);
      setError(null);
      return true;
    } catch (initError) {
      if (activeEngine.current !== engine) return false;
      setError("Failed to initialize audio engine");
      console.error(initError);
      return false;
    }
  }, [engine, isInitialized, session]);

  const saveSessionToBackend = useCallback(
    async (sessionToSave: Session, existingSessionId: string | null) => {
      if (!projectId) return;

      try {
        const sessionData = {
          name: "Audio Session",
          tracks: sessionToSave.tracks.map((track) => ({
            id: track.id,
            name: track.name || "Untitled Track",
            audioObjectId: track.id,
            gain: track.gain,
            pan: track.pan,
            mute: track.mute,
            solo: track.solo,
            clips: track.clips.map((clip) => ({
              id: clip.id,
              assetId: clip.assetId,
              start: clip.start,
              in: clip.in,
              duration: clip.duration,
              playbackRate: clip.playbackRate || 1.0,
            })),
          })),
          master_gain: sessionToSave.masterGain,
        };

        if (existingSessionId) {
          const response = await fetch(`/api/projects/${projectId}/sessions/${existingSessionId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(sessionData),
          });

          if (!response.ok) {
            throw new Error("Failed to update session");
          }

          return;
        }

        const response = await fetch(`/api/projects/${projectId}/sessions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sessionData),
        });

        if (!response.ok) {
          throw new Error("Failed to create session");
        }

        const savedSession = await response.json();
        setSessionId(savedSession.id);
      } catch (saveError) {
        console.error("Failed to save session:", saveError);
      }
    },
    [projectId]
  );

  useEffect(() => {
    if (loadingSession || session.tracks.length === 0) return;

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    saveTimeoutRef.current = setTimeout(() => {
      saveSessionToBackend(session, sessionId);
    }, 400);

    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [session, sessionId, loadingSession, saveSessionToBackend]);

  useEffect(() => {
    if (!engine || !isInitialized) return;

    const structureKey = getTrackStructureKey(session);
    if (structureKey === trackStructureKeyRef.current) {
      return;
    }

    playRequest.current++;
    setLoadingAssets(false);
    trackStructureKeyRef.current = structureKey;
    engine.loadSession(session);
  }, [engine, isInitialized, session]);

  const ensureSessionAssetsLoaded = useCallback(async (): Promise<Map<string, number>> => {
    const durations = new Map<string, number>();
    if (!engine || !projectId) return durations;
    await Promise.all(session.tracks.flatMap(track => track.clips.map(async clip => {
      const asset: AudioAsset = {
        id: clip.assetId,
        url: `/api/projects/${projectId}/audio/${clip.assetId}/download`,
      };
      engine.addAsset(asset);
      durations.set(clip.assetId, await engine.preloadAsset(clip.assetId));
    })));
    return durations;
  }, [engine, projectId, session.tracks]);

  const applyLoadedDurations = useCallback((durations: Map<string, number>) => {
    setDecodedDurations(previous => {
      if ([...durations].every(([id, duration]) => previous.get(id) === duration)) return previous;
      return new Map([...previous, ...durations]);
    });
  }, []);

  useEffect(() => {
    if (!isInitialized || session.tracks.length === 0) return;
    let cancelled = false;
    ensureSessionAssetsLoaded().then(durations => {
      if (cancelled) return;
      applyLoadedDurations(durations);
    }).catch(error => {
      if (!cancelled && error?.name !== "AbortError") setError("Failed to load audio files");
    });
    return () => { cancelled = true; };
  }, [isInitialized, session.tracks, ensureSessionAssetsLoaded, applyLoadedDurations]);

  const handlePlay = useCallback(async () => {
    if (!engine) return;

    const request = ++playRequest.current;
    const ready = await initializeAudioContext();
    const isCurrent = () => activeEngine.current === engine && request === playRequest.current;
    if (!ready || !isCurrent()) return;

    setLoadingAssets(true);
    try {
      const durations = await ensureSessionAssetsLoaded();
      if (!isCurrent()) return;
      const prepared = syncSessionWithAudioObjects(session, audioObjects, durations);
      const structureKey = getTrackStructureKey(prepared);
      if (structureKey !== trackStructureKeyRef.current) {
        const position = engine.getCurrentTime();
        trackStructureKeyRef.current = structureKey;
        engine.loadSession(prepared);
        engine.seek(position);
      }
      applyLoadedDurations(durations);
      setLoadingAssets(false);
      if (await engine.play() && isCurrent()) setError(null);
    } catch (playError) {
      if (isCurrent() && !(playError instanceof DOMException && playError.name === "AbortError")) {
        setError("Playback failed to start");
        console.error(playError);
      }
    } finally {
      if (isCurrent()) setLoadingAssets(false);
    }
  }, [engine, session, audioObjects, ensureSessionAssetsLoaded, initializeAudioContext, applyLoadedDurations]);

  const cancelPlay = useCallback(() => {
    playRequest.current++;
    setLoadingAssets(false);
    engine?.pause();
  }, [engine]);

  const handlePause = cancelPlay;
  const handleStop = useCallback(() => {
    cancelPlay();
    engine?.stop();
  }, [cancelPlay, engine]);

  const handleSeek = useCallback(
    async (time: number) => {
      if (!engine) return;
      const request = ++playRequest.current;
      setLoadingAssets(false);
      if (isInitialized) {
        engine.seek(time);
        return;
      }
      const ready = await initializeAudioContext();
      if (ready && request === playRequest.current) engine.seek(time);
    },
    [engine, initializeAudioContext, isInitialized]
  );

  const handleTrackDelete = useCallback(
    (trackId: string) => {
      removeObject(trackId);
      setSession((stored) => {
        const previousSession = syncSessionWithAudioObjects(stored, audioObjects, decodedDurations);
        return {
          ...previousSession,
          tracks: previousSession.tracks.filter((track) => track.id !== trackId),
        };
      });
    },
    [removeObject, audioObjects, decodedDurations]
  );

  const handleTrackUpdate = useCallback(
    (trackId: string, updates: Partial<Track>) => {
      if (!engine) return;

      if (isInitialized) {
        if (updates.gain !== undefined) {
          engine.setTrackGain(trackId, updates.gain);
        }
        if (updates.pan !== undefined) {
          engine.setTrackPan(trackId, updates.pan);
        }
        if (updates.mute !== undefined) {
          engine.setTrackMute(trackId, updates.mute);
        }
        if (updates.solo !== undefined) {
          engine.setTrackSolo(trackId, updates.solo);
        }
      }

      setSession((stored) => {
        const previousSession = syncSessionWithAudioObjects(stored, audioObjects, decodedDurations);
        return {
          ...previousSession,
          tracks: previousSession.tracks.map((track) =>
            track.id === trackId ? { ...track, ...updates } : track
          ),
        };
      });
    },
    [engine, isInitialized, audioObjects, decodedDurations]
  );

  // Must be defined before any early returns to satisfy Rules of Hooks
  const handleSeekVoid = useCallback(
    (time: number) => { void handleSeek(time); },
    [handleSeek]
  );

  if (!projectId) {
    return (
      <div className="flex h-full items-center justify-center bg-black text-zinc-500">
        Invalid project
      </div>
    );
  }

  if (!engine) {
    return (
      <div className="flex h-full items-center justify-center bg-black text-zinc-500">
        Initializing audio engine...
      </div>
    );
  }

  if (loadingSession) {
    return (
      <div className="flex h-full items-center justify-center bg-black text-zinc-500">
        Loading session...
      </div>
    );
  }

  if (loadingAssets) {
    return (
      <div className="flex h-full items-center justify-center bg-black text-zinc-500">
        Loading audio files...
      </div>
    );
  }

  if (audioObjects.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-black text-zinc-400">
        <p className="text-lg">No audio files found</p>
        <p className="text-sm text-zinc-600">
          Upload audio files from the object panel to get started
        </p>
      </div>
    );
  }

  return (
    <AudioEngineProvider
      engine={engine}
      isInitialized={isInitialized}
      isPlaying={isPlaying}
      currentTime={currentTime}
      onPlay={handlePlay}
      onPause={handlePause}
      onStop={handleStop}
      onSeek={handleSeekVoid}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-black">
        {error && (
          <div className="border-b border-red-900 bg-red-950/20 px-4 py-2 text-sm text-red-400">
            {error}
          </div>
        )}

        <AudioViewer
          projectId={projectId}
          session={session}
          currentTime={currentTime}
          onTrackUpdate={handleTrackUpdate}
          onSeek={handleSeekVoid}
          onTrackDelete={handleTrackDelete}
        />
      </div>
    </AudioEngineProvider>
  );
}
