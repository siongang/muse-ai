import type { PhraseRange, Song } from "./song";

export const MIN_LOOP_SECONDS = 0.05;

// Open with two authored bars when available. Keep the first marker within
// reach even for unmetered recordings and unusually slow performances.
export function initialLoopRange({ duration, barStarts }: Pick<Song, "duration" | "barStarts">): PhraseRange | null {
  if (!Number.isFinite(duration) || duration < MIN_LOOP_SECONDS) return null;
  const twoBars = barStarts?.length === 2 ? duration : barStarts?.[2];
  const end = twoBars !== undefined && twoBars >= MIN_LOOP_SECONDS && twoBars <= 6 ? twoBars : 4;
  return { start: 0, end: Math.min(duration, end) };
}
