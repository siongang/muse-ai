import assert from "node:assert/strict";
import { test } from "node:test";
import { ObjectType, type AudioObject } from "@/types";
import {
  getTrackStructureKey,
  syncSessionWithAudioObjects,
} from "../../src/features/audio-engine/components/studio-session";

test("the studio render keeps the decoded clip duration used to start playback", () => {
  const audio: AudioObject = {
    id: "recording",
    name: "recording.wav",
    type: ObjectType.Audio,
    parentId: null,
    children: [],
    metadata: { duration: 18, format: "wav", sampleRate: 44100, channels: 2 },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const stored = { tracks: [], masterGain: 1 };
  const beforeDecode = syncSessionWithAudioObjects(stored, [audio], new Map());
  assert.equal(beforeDecode.tracks[0].clips[0].duration, 18);

  const loadedDurations = new Map([[audio.id, 18.25]]);
  const playSession = syncSessionWithAudioObjects(beforeDecode, [audio], loadedDurations);
  const renderedSession = syncSessionWithAudioObjects(stored, [{ ...audio }], new Map(loadedDurations));
  assert.equal(playSession.tracks[0].clips[0].duration, 18.25);
  assert.equal(renderedSession.tracks[0].clips[0].duration, 18.25);
  assert.equal(getTrackStructureKey(renderedSession), getTrackStructureKey(playSession),
    "the studio session effect must not replace the session after Play");
});
