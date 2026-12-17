export const sampleRate = 24_000;
export const firstPitch = 21;
export const lastPitch = 108;

export function framesForPitch(pitch) {
  return Math.round(sampleRate * (6 - (pitch - firstPitch) * 3 / (lastPitch - firstPitch)));
}
