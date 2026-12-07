# Audio engine lifecycle

MUS-58 fences playback requests independently of asset preparation. A pause can preserve a useful decode, while replacing the session or disposing the engine invalidates in-flight loads. The studio adapter uses the prepared durations before starting the transport and ignores completions from superseded playback requests. The lifecycle contract lives in the [audio engine design](../tdd/audio-engine.md#commands-and-lifecycle).

## Local evidence

Node 22.23.5 passed the frontend lint, type check, 39 unit tests, and production build. The existing Chromium audio-render suite passed all 12 offline renders at 44.1 and 48 kHz within one sample frame.

In headless Chromium 158.0.8127.108, a click started playback on a real AudioContext. Programmatic suspend paused transport and retained a nonzero position. Programmatic context resume left the transport paused. Explicit play restarted it and disposal closed the context. Physical audio route changes, OS sleep or interruption, and browser-specific recovery on Safari and mobile still need live verification under [MUS-60](https://linear.app/music-ai-platform/issue/MUS-60).
