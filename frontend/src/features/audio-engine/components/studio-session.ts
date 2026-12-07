import type { AudioObject } from "@/types";
import type { Session, Track } from "../core";

function getAudioDuration(audioObject: AudioObject): number | null {
  const duration = audioObject.metadata.duration;
  return typeof duration === "number" && Number.isFinite(duration) && duration > 0
    ? duration
    : null;
}

function buildTrackFromAudioObject(
  audioObject: AudioObject,
  existingTrack: Track | undefined,
  decodedDuration: number | undefined,
): Track {
  const clip = existingTrack?.clips[0];
  const duration = decodedDuration ?? getAudioDuration(audioObject) ?? clip?.duration ?? 1;

  return {
    id: audioObject.id,
    name: audioObject.name,
    clips: [
      {
        id: clip?.id ?? `clip-${audioObject.id}`,
        assetId: audioObject.id,
        start: clip?.start ?? 0,
        in: clip?.in ?? 0,
        duration,
        playbackRate: clip?.playbackRate ?? 1.0,
      },
    ],
    gain: existingTrack?.gain ?? 1.0,
    pan: existingTrack?.pan ?? 0.0,
    mute: existingTrack?.mute ?? false,
    solo: existingTrack?.solo ?? false,
  };
}

export function syncSessionWithAudioObjects(
  previousSession: Session,
  audioObjects: AudioObject[],
  decodedDurations: ReadonlyMap<string, number>,
): Session {
  const existingTrackMap = new Map(previousSession.tracks.map((track) => [track.id, track]));
  const nextTracks = audioObjects.map((audioObject) =>
    buildTrackFromAudioObject(audioObject, existingTrackMap.get(audioObject.id), decodedDurations.get(audioObject.id))
  );

  const sessionChanged =
    nextTracks.length !== previousSession.tracks.length ||
    nextTracks.some((track, index) => {
      const prev = previousSession.tracks[index];
      if (!prev) return true;
      return (
        prev.id !== track.id ||
        prev.name !== track.name ||
        prev.clips[0]?.duration !== track.clips[0]?.duration
      );
    });

  if (!sessionChanged) {
    return previousSession;
  }

  return {
    ...previousSession,
    tracks: nextTracks,
  };
}

export function getTrackStructureKey(session: Session): string {
  return JSON.stringify(session.tracks.map(track => [
    track.id, track.clips.map(clip => [clip.id, clip.assetId, clip.start, clip.in, clip.duration]),
  ]));
}
