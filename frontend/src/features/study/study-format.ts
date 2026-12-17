export function timeLabel(seconds: number, precise = false): string {
  const ticks = Math.floor(Math.max(0, seconds) * 100 + 0.00001);
  const minutes = String(Math.floor(ticks / 6000)).padStart(2, "0");
  const wholeSeconds = String(Math.floor(ticks / 100) % 60).padStart(2, "0");
  return precise ? `${minutes}:${wholeSeconds}.${String(ticks % 100).padStart(2, "0")}` : `${minutes}:${wholeSeconds}`;
}

export const isBlack = (pitch: number) => [1, 3, 6, 8, 10].includes(pitch % 12);
