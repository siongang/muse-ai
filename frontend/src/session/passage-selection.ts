import type { PhraseRange } from "./song";

export const minimumPassageSeconds = 0.05;

function sourceSeconds(value: string | number) {
  if (typeof value === "number") return value;
  const text = value.trim();
  return /^(?:\d+|\d*\.\d+)$/.test(text) ? Number(text) : NaN;
}

// Keep the draft separate from the player’s armed phrase until an explicit action.
export function parsePassageSelection(
  startValue: string | number, endValue: string | number, duration: number,
): PhraseRange | null {
  const start = sourceSeconds(startValue);
  const end = sourceSeconds(endValue);
  if (!Number.isFinite(duration) || !Number.isFinite(start) || !Number.isFinite(end) ||
      start < 0 || end <= start || end > duration) return null;
  // Subtracting two valid timestamps can round a 50 ms interval down (e.g. 2.05 − 2).
  if (end - start + Number.EPSILON * end < minimumPassageSeconds) return null;
  return { start, end };
}

export function visiblePassageSelection(start: number, seconds: number, duration: number): PhraseRange | null {
  if (!Number.isFinite(seconds)) return null;
  return parsePassageSelection(start, Math.min(start + seconds, duration), duration);
}
