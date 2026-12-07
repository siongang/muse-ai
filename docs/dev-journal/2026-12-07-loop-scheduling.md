# Audio-clock loop scheduling

[MUS-18](https://linear.app/music-ai-platform/issue/MUS-18) schedules each repeat from a fixed audio-clock epoch. The [loop contract](../tdd/audio-engine.md#loop-scheduling) describes how edits, seek, stop and replacement affect an armed range.

Run `npm run test:audio-render` from `frontend` on Node 22. At 44.1 and 48 kHz, Chromium rendered 101 attacks per channel over the initial occurrence and 100 wraps at 0.5×, 0.75× and 1×. The scheduler fixture delayed a 25 ms tick by 150 ms. The renders measured playback at the loop start, exclusion of a clip starting at the loop end and reconstruction of the held note, all within one sample frame. The pause fixture suspended the render after two audible occurrences, paused the transport, then resumed rendering to verify the queued third occurrence stayed silent.

The non-unit rates use native buffer resampling in the fixture. Production playback remains at rate 1. The stall is injected into scheduler dispatch against an offline audio clock. Physical output, pitch preservation and clicks at arbitrary waveform seams need separate validation.
