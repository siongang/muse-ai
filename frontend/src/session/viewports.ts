import { passageAt, zoomLevels, type Zoom } from "./passage";

export type SongView = "practice" | "study";
// A manual start pins the viewport. Without one it follows the transport.
type Viewport = { zoom: Zoom; pan?: number };
type Viewports = Record<SongView, Viewport> & { active: SongView; playing: boolean };

export function initialViewports(zoom: Zoom, active: SongView, playing: boolean): Viewports {
  return { active, playing, practice: { zoom }, study: { zoom } };
}

function clampStart(start: number, duration: number, seconds: number) {
  return Math.max(0, Math.min(duration - seconds, start));
}

export function visiblePassage({ zoom, pan }: Viewport, duration: number, position: number) {
  const page = passageAt(duration, position, zoom);
  return pan === undefined ? page : { ...page, start: clampStart(pan, duration, page.seconds) };
}

// Revisit a manually positioned view in place when possible. If playback has
// moved on, reveal its new position without changing zoom or enabling follow.
export function activateView(state: Viewports, active: SongView, playing: boolean, duration: number, position: number) {
  if (state.active === active && state.playing === playing) return state;
  let viewport = state[active];
  if (playing && !state.playing) {
    viewport = { zoom: viewport.zoom };
  } else if (state.active !== active && viewport.pan !== undefined) {
    const { start, seconds } = visiblePassage(viewport, duration, position);
    const visible = position >= start && (position < start + seconds || start === duration - seconds);
    const pan = visible ? start : clampStart(position - seconds / 2, duration, seconds);
    viewport = { ...viewport, pan };
  }
  return { ...state, active, playing, [active]: viewport };
}

export function panViewport(viewport: Viewport, duration: number, position: number, delta: number): Viewport {
  if (!Number.isFinite(delta)) return viewport;
  const { start, seconds } = visiblePassage(viewport, duration, position);
  const pan = clampStart(start + delta, duration, seconds);
  return pan === start ? viewport : { ...viewport, pan };
}

export function zoomViewport(viewport: Viewport, duration: number, position: number, delta: number, anchor: number): Viewport {
  if (!Number.isFinite(delta) || !Number.isFinite(anchor) || duration <= zoomLevels[0]) return viewport;
  const { start, seconds } = visiblePassage(viewport, duration, position);
  const zoom = Math.max(zoomLevels[0], Math.min(duration, zoomLevels[zoomLevels.length - 1], seconds * Math.exp(delta / 400)));
  if (zoom === seconds) return viewport;
  const pan = start + (seconds - zoom) * Math.max(0, Math.min(1, anchor));
  return { zoom, pan: clampStart(pan, duration, zoom) };
}
