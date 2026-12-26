import type { PhraseRange } from "./song";
import type { Waveform } from "./waveform";

export type PianoSound = "electric" | "acoustic";
export type PlaybackSource = "recording" | "midi";

// The workspace consumes a single snapshot and sends commands back to its owner.
// The live player and silent Storybook controls both implement this contract.
export interface WorkspacePlayer {
  position: number;
  playing: boolean;
  starting: boolean;
  loop: boolean;
  phrase?: PhraseRange | null;
  volume: number;
  source: PlaybackSource;
  waveform?: Waveform;
  pianoSound: PianoSound;
  soundLoading: boolean;
  audition?(pitches: number[]): void;
  toggle(): void;
  pause(): void;
  seek(seconds: number): void;
  toggleLoop(): void;
  setPhrase?(phrase: PhraseRange | null): void;
  setVolume(volume: number): void;
  setSource(source: PlaybackSource): void;
  setPianoSound(sound: PianoSound): Promise<void>;
}
