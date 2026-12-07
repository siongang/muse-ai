# Shared transport at normal speed

[MUS-17](https://linear.app/music-ai-platform/issue/MUS-17) extends the studio's project-owned engine with the [shared transport contract](../tdd/audio-engine.md#shared-transport-at-rate-1). Track, note and rhythm consumers read the same immutable snapshot. Changing a subscriber leaves playback, queued work and mix with the engine.

The prepared-source adapter takes decoded recordings or stems, authored click timestamps and note spans with resolved sounding ends. A replaceable note renderer prepares the note buffers before playback. All sources enter the same clip scheduler and per-source mixer. A seek reconstructs the audible part of a prepared note by starting from its source offset. The fixture's impulses represent timing markers. Production instrument quality, periodic click generation, loops and slowdown have their own tickets.

## Browser evidence

With Node 22.23.5, run `npm run check`, `npm run build`, and `npm run test:audio-render` from `frontend`. Pass a filename after `npm run test:audio-render --` to save the measured frame indices and sample levels. The render suite runs the existing 12 clock tests plus eight shared-transport renders in Chromium with native `OfflineAudioContext`.

| Scenario | Chrome 158 at 44.1 kHz, left / right onset frames | Chrome 158 at 48 kHz, left / right onset frames |
| --- | --- | --- |
| Stems, MIDI and click together | 1764, 4410, 5292 / 1764, 4851, 5292 | 1920, 4800, 5760 / 1920, 5280, 5760 |
| Seek to 80 ms during a pedal-extended note | 882, 1764 / 1323, 1764 | 960, 1920 / 1440, 1920 |
| Pause with queued output | ∅ / ∅ | ∅ / ∅ |
| Solo piano and click, then mute the click | 1764, 4410 / ∅ | 1920, 4800 / ∅ |

The coincident onset summed the stem and note on the left and the stem and click on the right, both to a measured amplitude of 0.50. Subsequent isolated impulses verified each contribution. All eight renders met the one-frame timing tolerance. This captures the shared graph's offline output. Live output latency, hardware or browser interruptions, and parity with the full piano page remain separate gates.
