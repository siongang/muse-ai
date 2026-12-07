# Making playback feel immediate

[Research overview](README.md) · [Rhythm contract](rhythm.md)

[DAW engine research and proposed build sequence](daw-engine.md) adds block processing, shared audio/MIDI architecture, SoundFont integration criteria and a reproduced scheduling calculation from this checkout. It is a proposal, not an implemented engine replacement.

## What fast means

Measure time to first sound, response to a gesture, audio continuity, synchronization and visual smoothness separately. A responsive play button can hide a late click. A perfect waveform can accompany a drifting video. Faster inference helps time to notes, but should have no bearing on the next loop once media is available.

[Live's resource guide](https://www.ableton.com/en/manual/computer-audio-resources-and-strategies/) explains its processing load relative to the time available per audio buffer. [JUCE's processor interface](https://docs.juce.com/master/classAudioProcessor.html) illustrates block processing in native software. At 48 kHz a 128-frame block lasts 2.67 ms. A rare missed deadline matters even with low average CPU. Smaller buffers reduce one component of latency while leaving less scheduling margin. This illustrates the constraint. The competitors' exact buffer sizes, languages and DSP libraries are unknown.

## Reuse assessment in this checkout

| Code | Keep | Pressure point |
|---|---|---|
| [Studio clock](../../../frontend/src/features/audio-engine/core/clock.ts), [scheduler](../../../frontend/src/features/audio-engine/core/scheduler.ts), [graph](../../../frontend/src/features/audio-engine/core/graph.ts) | Audio time, scheduled sources, track gain/pan and master | Generalize time mapping for rate and loops. Keep legacy session types at the edge. |
| [Studio engine](../../../frontend/src/features/audio-engine/core/engine.ts) | Decoded buffers for short clips and local mix controls | Whole-file decode and retained buffers scale with track count and duration. Profile eviction. |
| Piano transport (held local path `../../../frontend/src/features/piano/transport.ts`) | Look-ahead note scheduling, held-note reconstruction, cancellation generation | MIDI uses context time. Recording uses media time and wraps in animation frames. That loop can be late under UI load. Switching source restarts playback. |
| Performance (held local path `../../../frontend/src/features/piano/performance.ts`) and visuals (held local path `../../../frontend/src/features/piano/visuals.tsx`) | Shared notes, pedal semantics and drawing | Active-note lookup scans the list. Measure dense passages and index overlapping intervals if needed. |
| Piano API (held local path `../../../frontend/src/features/piano/api.ts`) | Typed conversion into playable data and stable job identity | Playback should also work before results exist. A song can have several analysis jobs. |

**Rebuild the timing boundary incrementally.** Define a small transport interface for load, play, pause, seek, rate, loop, position and disposal. Put the current players behind it individually. Run identical fixture commands against both. Move the proven mix graph and note scheduler behind one active clock for local playback. Retire duplicated timing code after parity. Keep React, network calls and database types outside scheduling. Avoid binding the player to mixer snapshots or a specific model.

## Clock and signal path

- Keep the original recording in seconds. On each transport change capture source position s0, context time t0 and rate r. Until the next change, source position is s0 + (t − t0) × r. Invert to schedule a source event. Split across loop boundaries, use integer wrap counts, and treat loop ends as exclusive. Do not advance time by counting frames.
- Feed original **or** aligned stems through gain ramps, then a common rate/pitch stage where feasible. Add synthesized notes and click on separate gain buses before master. Avoid doubling the original with reconstructed stems. Compensate measured processing delay on parallel paths. Keep a shared sample origin including leading silence and codec offsets. Use impulses to check alignment.
- Use [Web Audio scheduled starts and AudioParams](https://www.w3.org/TR/webaudio/) for exact future events. A timer replenishes the queue. The [two clocks explanation](https://web.dev/articles/audio-scheduling) covers why firing audio directly from UI timers jitters. The piano code already wakes every 25 ms for roughly 120 ms of look-ahead. Tune under load. Pre-schedule both sides of a wrap. On edits invalidate stale callbacks, stop queued nodes, ramp old audio out and reconstruct notes held at destination. A short optional seam fade should preserve loop length and the next attack.
- For simple short loops use scheduled buffer segments. For custom continuous DSP consider [AudioWorklet with a bounded ring buffer](https://developer.chrome.com/blog/audio-worklet-design-pattern). Decode, fetch and allocate outside the render callback. Keep work bounded, avoid locks, garbage and logging there, and count underruns. WASM helps port measured DSP bottlenecks. It cannot rescue blocking I/O. Shared memory requires compatible isolation headers. Test those headers with embedded video before relying on them.
- Compute visible position from estimated audible output time using getOutputTimestamp where supported. Calibrate device latency and provide a visual offset fallback. Animation frames paint the latest state. A dropped frame should skip a picture, never a beat. Pause cleanly on device interruption and rebuild scheduling on resume.

## Slowdown is a separate engineering problem

Changing a buffer source's playbackRate also shifts pitch. A media element with pitch preservation can serve simple preview. For synchronized stems, compare a common stereo stretch after the mix with per-stem processing only when independent pitch changes are needed. Keep transient and stereo alignment. Evaluate a transient-aware time-domain approach against a phase-based stretcher on drums, pedal-heavy piano and vocals. Listen for smeared attacks, phasing and repeated transients at 0.5×, 0.75× and 1×.

[Rubber Band's integration notes](https://breakfastquay.com/rubberband/integration.html) explain variable input/output demand, startup padding and delay. Prototype a pull-based adapter, prime before the downbeat, discard startup delay, and pre-roll after seek. Verify licensing and browser build cost before selecting a library. A cached worker render at common speeds is a fallback if live processing misses deadlines. Key shift and speed must remain separate controls. If transposing sound, label concert versus sounding note displays.

## Keep large recordings usable

Five minutes of stereo float32 at 48 kHz costs 300 × 48,000 × 2 × 4 = 115.2 MB per decoded track. Six stems plus original cost 806.4 MB before copies, video and caches. Download size is a poor proxy.

Start playback from a local object URL or seekable source. Load other tracks on demand. For long sessions retain bounded decoded windows around playhead and both loop edges. Prefetch before swapping sources. Use a memory budget and evict distant blocks. HTTP ranges help fetching, but arbitrary compressed byte slices are not independently decodable. Use indexed segments or a supported streaming decoder. Keep time origins exact across segment boundaries.

Precompute multiresolution min/max peaks, draw visible tiles at the nearest resolution and cache static backgrounds. Composite playhead and selection independently. Cull offscreen notes and tracks. Use a sorted onset cursor during play and an overlap index or checkpoints on seek. Update React controls at human-readable frequency. Profile before moving Canvas to a worker or adopting WebGL.

Keep ML, separation, analysis, export and durable waveform generation in background jobs under existing artifact rules. Playback gestures should work locally with the network disconnected once their media is buffered.

## Video has two integrations

**Uploaded file.** Preserve the original video and audio start timestamps. Normalize audio without silently trimming the offset. Play the audible track once. For tight local loops let the audio engine lead and mute the video element. Use [video frame callbacks](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback) to compare presented media time with audible source position. Ignore tiny errors, gently correct persistent drift and seek for large jumps. Pause or show catching-up state during buffering. Pre-seek or cache short local spans if keyframe delays spoil repetition. Test variable frame rate, rotation, mirroring and audio lead-in.

**YouTube reference.** Use a visible official player where embedding is permitted. Follow its reported time and state in this mode. Query supported rates, confirm actual rate changes, suspend cues during buffering and re-anchor after seek. Expect coarse loops and unavailable embeds. Keep controls unobstructed. Offer timestamp bookmarks and open-original fallback. Review the [IFrame API](https://developers.google.com/youtube/iframe_api_reference) and [developer policies](https://developers.google.com/youtube/terms/developer-policies) before shipping. An embed provides playback control without raw samples for separation or transcription. Do not build extraction, altered playback or synchronized replacement audio around the embed. Offer a separate authorized file workflow for full processing. Test embed usefulness early.

## Proposed performance gates, still unmeasured

Use a release build on a named baseline laptop in Chrome and Safari, then a lower-memory device. Record browser, output device, sample rate, cold versus warm state and p50/p95 over 30 interactions. Separate Bluetooth delay. Capture rendered impulses or loopback audio independently of UI timestamps.

| Experiment | Initial target and failure signal |
|---|---|
| Warm play/seek with buffered media | p95 gesture to audible response below 100 ms on wired output. Log decode and output delay separately. |
| Two-bar loop, click, stems, MIDI at three rates | 100 wraps with no lost or doubled attack, no accumulating drift, local click-to-reference p95 under 10 ms after common delay compensation. |
| Zoom and drag during six-track playback | p95 paint interval below 20 ms on 60 Hz display. Inject a 150 ms main-thread stall and count missed events and audible gaps separately. |
| Ten-minute local video with seeks | p95 displayed-frame error under 50 ms in steady play. Report recovery time separately. Report embedded playback separately without assuming parity. |
| Long session and repeated opens | Track peak and retained memory, underruns, live nodes and listeners. Verify cache plateaus and disposed sessions release resources. |

Use known timestamps first to isolate engine error from model error. Repeat with real songs for listening quality. Keep the browser as the first target. Reconsider a native audio host only if measured requirements such as system capture, reliable offline work or live monitoring justify a second runtime.
