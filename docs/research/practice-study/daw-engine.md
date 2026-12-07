# DAW playback engines and our shared engine

Researched 6 December 2026. This is an implementation proposal, not a claim of implemented behavior or an adopted replacement for [component contracts](../../COMPONENTS.md). No production engine code changed in this research pass. The existing [playback research](engine.md) owns broader performance, streaming, slowdown and video evaluation details; this page adds DAW processing principles, a current-code audit and build sequence.

Subsequent implementation: [MUS-57 timing foundation](../../dev-journal/2026-12-06-audio-clock-foundation.md) corrects the scheduling calculation and mix-continuity issues below, with unit and offline browser rendering evidence. The audit describes the pre-fix baseline; the build sequence below records the research proposal. The [audio engine TDD](../../tdd/audio-engine.md) owns the current design and delivery sequence.

## What a DAW does

A DAW renders a graph of sources, instruments, effects and mixers against an audio-device clock. Audio clips provide samples; MIDI clips provide timed events that an instrument turns into samples. Once synthesized, instrument audio participates in the same graph as recorded audio. JUCE's [AudioProcessor](https://docs.juce.com/master/classjuce_1_1AudioProcessor.html) processes audio blocks alongside MIDI, and its [MidiBuffer](https://docs.juce.com/master/classjuce_1_1MidiBuffer.html) stores event positions in samples within the block. These are documented implementation interfaces, not evidence about the proprietary internals of every DAW.

For each render block, determine the corresponding transport interval, collect its events, read prepared source samples, render instruments at the correct event offsets, process the routing graph in dependency order, compensate path latency and write the output. A 128-frame block at 48 kHz has about 2.67 ms of duration. This is an illustrative processing budget, not a promised device latency or universal block size.

The UI requests changes rather than producing each beat. Ardour documents separate [UI, audio and background transport/I/O threads](https://ardour.org/transport_threading.html). Its background work prepares data that cannot be fetched within an audio deadline. JACK explicitly excludes blocking I/O, allocation and locks from its [process callback](https://jackaudio.org/api/group__ClientCallbacks.html). Apply that separation to our browser runtime: fetching, decoding, loading sound banks, persistence and ML stay outside audio rendering.

Latency must be tracked per path. An instrument or time stretcher can return audio later than a direct recording path. Ableton describes [delay compensation](https://help.ableton.com/hc/en-us/articles/209072409-Delay-Compensation-FAQ): faster paths are delayed to align with the slowest. This makes aligned playback possible but does not eliminate device or live-monitoring latency. External MIDI devices and native plugins need their own measured timing contracts.

## Browser implementation

Use one AudioContext for the local session. Web Audio already supplies the rendering graph and scheduled audio sources; we implement transport, event scheduling, asset management and source adapters around it. The [Web Audio specification](https://www.w3.org/TR/webaudio/) defines control/rendering execution and scheduled starts. Custom continuous DSP belongs in an AudioWorklet; do not rebuild native gain, pan or buffer playback without a measured need.

The desired signal paths are:

```text
Recording / stems -> audio renderer ----> track gain/pan --+
MIDI events ------> instrument renderer -> track gain/pan --+-> buses -> master -> output
Beat map ---------> click renderer -----> click gain ------+

Transport and time mapping schedule every renderer.
Waveforms, roll, keys, staff and local video follow transport snapshots.
Asset loading prepares data outside the rendering path.
```

Maintain distinct time domains:

| Domain | Purpose |
|---|---|
| Source seconds | Stable recording, note, phrase and analysis coordinates |
| Musical beats/bars | Beat-map and meter interpretation, including changing tempo |
| Audio-context seconds / render frames | Precise output scheduling |
| Audible-output estimate | Align visual presentation with the output device |

At an epoch with source position s0, context time t0 and positive rate r, source position is s0 + (t - t0) * r. A source event at s schedules at t0 + (s - s0) / r. Split scheduling windows at loop and rate boundaries. Repeated loop occurrences need distinct event identities even when their source timestamps match. Beat-map corrections do not move saved source-second endpoints unless explicitly requested.

Timers may replenish a queue but must not directly determine note timing. Events must reach the rendering thread before their timestamps. A main-thread scheduler can still starve during a stall longer than its look-ahead: AudioWorklet alone does not fix an empty event queue. Measure the initial look-ahead implementation; move prepared event scheduling into a worker/worklet when needed, with bounded queues and explicit recovery. Do not replay a backlog of missed attacks after throttling.

Use [getOutputTimestamp](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/getOutputTimestamp) where available to estimate the audible position for visuals, with a fallback. This is separate from DSP path-delay compensation. React and animation frames subscribe to state; they do not advance transport. Browser lifecycle and output-device changes require explicit interruption/resume handling. Browser playback is feasible, but it is not a blanket guarantee of native DAW latency, background execution or device control.

## Current checkout: reuse and gaps

| Area | Current implementation | Required next behavior |
|---|---|---|
| Audio | Studio decodes files to AudioBuffers and mixes through gain/pan/master | Keep graph; bound memory and add source adapters |
| MIDI | Piano has its own AudioContext, oscillator voices and look-ahead scheduler | Integrate notes into the same transport and mixer as audio |
| Recording in piano player | HTMLAudioElement; choice between recording and MIDI | Allow simultaneous local audio and instruments |
| Time | Studio Clock maps context time at rate 1; piano has separate rate/loop mapping | One shared, tested mapping and command lifecycle |
| MIDI data | Piano Performance flattens nonpercussion tracks; retains pitches/velocity and derived soundEnd | Preserve channel, instrument/program, controller and percussion identity for general MIDI |
| Sustain | Piano converts pedal into note sounding duration | Retain raw controller events for full MIDI playback; avoid applying pedal twice |
| Speed | Studio playbackRate is reserved/commented out | Synchronize MIDI rate with a separately evaluated audio time stretcher |
| Loops | Piano schedules note wraps; studio LoopState is reserved | Schedule both sides of audio/MIDI wraps against one clock |
| Assets | Whole-file fetch/decode into retained buffers | Shared loading promises, visible readiness/errors, memory budget and later streaming |

Code inspected: [clock](../../../frontend/src/features/audio-engine/core/clock.ts), [scheduler](../../../frontend/src/features/audio-engine/core/scheduler.ts), [utilities](../../../frontend/src/features/audio-engine/core/utils.ts), [graph](../../../frontend/src/features/audio-engine/core/graph.ts), [engine](../../../frontend/src/features/audio-engine/core/engine.ts), piano transport (held local path `../../../frontend/src/features/piano/transport.ts`), performance adapter (held local path `../../../frontend/src/features/piano/performance.ts`).

### Reproduced scheduling calculation

The studio scheduler calls calculateClipScheduling(clip, windowStart), then uses context.currentTime + delay as the start. After the initial window, windowStart is the future scheduling cursor, not the source position corresponding to currentTime. The resulting start can be early.

The actual helper was executed with clip.start = 0.210, windowStart = 0.200 and contextNow = 0.025, with source/context origins both zero. It returns delay = 0.010, giving scheduledContextTime = 0.035 instead of 0.210: 175 ms early. This is a deterministic calculation repro, not an audio loopback measurement. Clips starting together at the initial position can hide the issue. Use the inverse clock mapping above; test delayed clip onsets and seeked origins before consolidating.

The scheduler also skips muted/non-solo clips at scheduling time. Unmuting a skipped clip can reconstruct it from the advancing future cursor with the same incorrect time anchor. Verify mix changes mid-clip and avoid making future event eligibility depend solely on gain state.

## Instrument selection

SpessaSynth is a candidate instrument backend. Its [WorkletSynthesizer](https://spessasus.github.io/spessasynth_lib/classes/WorkletSynthesizer/) accepts an existing BaseAudioContext and supports note/controller/program messages. [SynthMethodOptions.time](https://spessasus.github.io/spessasynth_core/interfaces/SynthMethodOptions/) provides an execution timestamp. Its documented [Worklet versus Worker tradeoffs](https://spessasus.github.io/spessasynth_lib/extra/comparing-synthesizers/) require browser/device evaluation, including the documented Chromium SF3 issue. Prefer an SF2 fixture initially to isolate that variable.

Keep an instrument adapter with preparation, timestamped events, output routing, reset/cancellation, readiness/error state and disposal. Preserve independent mixer control even if several MIDI channels share a synthesizer. Validate per-channel output routing. Our transport owns time; adopting a library's independent MIDI sequencer would require proving it follows that same authority.

Timestamp support does not prove seek cancellation. Before adoption, enqueue future notes and then pause/seek/rate-change immediately. Verify stale queued note-ons cannot reappear after panic or reset. If cancellation needs an adapter extension or queue reset, resolve that before production integration. On seek, restore program, relevant controllers and held-note state. Reconstructing a sustained note by retriggering its attack is an approximation; exact sample-state reconstruction needs pre-roll/checkpoints or an explicit limitation.

A dedicated sampled piano is another implementation of the same instrument boundary. Compare sound quality, download/decode size, velocity layers, sustain/release behavior, CPU and licensing. A good bank determines much of SoundFont quality. Native VST hosting is a separate runtime project; Steinberg specifies [host interfaces](https://steinbergmedia.github.io/vst3_dev_portal/pages/Technical%2BDocumentation/Host%2BRequirements/Index.html). Browser packaging alone does not implement them.

## Proposed build sequence

1. **Characterize and correct timing.** Add authored offset impulses and note events. Correct future clip placement; cover seek origins, muted-to-audible clips, delayed context resume and pending-play cancellation. Establish one runtime-neutral transport API using the current component contract.
2. **Unify local playback at rate 1.** Reuse the studio graph and useful piano scheduling behavior under one clock. Demonstrate recording plus several stems plus MIDI plus click concurrently. Preserve position across source/panel changes. Retire the second clock only after parity. Build this in the existing studio integration host without redesigning its UI.
3. **Evaluate the instrument adapter.** Compare oscillator fallback, sampled piano and SpessaSynth SF2 with identical fixtures. Verify timestamp accuracy, output routing, queue cancellation, pedal, retriggers, polyphony and resource cleanup. Select on measured behavior and listening evidence.
4. **Complete loops and musical timing.** Pre-schedule wraps; define hard cut versus release-tail policy and optional audio seam treatment without changing loop length. Use beat-map anchors and meter for bar selections/count-in; preserve the performance's original timing by default.
5. **Add pitch-preserving practice speed.** Evaluate time stretching with startup delay, pre-roll and latency alignment. [Rubber Band's integration notes](https://breakfastquay.com/rubberband/integration.html) explain variable input/output demand and scheduled-ratio delay. A browser/WASM build, license and quality evaluation is still needed before selecting it. Direct playbackRate changes pitch and is not a substitute. Initially a common recorded-audio stretch bus can preserve stem coherence, with click/MIDI retimed separately and delay-compensated.
6. **Harden long sessions and platform behavior.** Memory budget/cache eviction, bounded decode buffers where needed, background/interruption policy, output changes and local video sync. Add native hosting only against explicit requirements and measured browser limits.

The involved implementation layers are frontend playback core, source/artifact adapters and existing studio integration. ML inference remains in backend providers/jobs; playback never calls models. Local file imports remain possible. Published derived media still follows ArtifactRecord lineage and metadata rules. Record architectural adoption in a dev journal and update owning contracts when implementation begins; this research does not change those contracts or Linear execution status.

## Evidence required before calling it reliable

- Render authored audio impulses and MIDI instrument test events with known offsets; compare observed onset samples with expected positions. Test late clips, varied origins, 44.1/48 kHz, and different buffer lengths. Use a synthetic instrument for timing so sample-bank attack is not mistaken for scheduler error.
- Repeat seek/pause/stop/play, queued-event cancellation, rate/loop edits and context resume during loading. Verify no stuck notes, stale attacks or duplicate sources; state restoration includes sustain and instrument state.
- Run 100 loop wraps across audio, MIDI and click; distinguish intended seam fades/release tails from lost/doubled events. Verify no cumulative drift, including changing-tempo bar selections.
- Separate deterministic offline sample-placement checks from live browser output captures. Inject 150 ms main-thread stalls during zoom/drag, test hidden-tab behavior, and report queue starvation rather than promising continuity from a timer alone.
- Measure relative output alignment, command response, DSP latency, cold loading, memory, underruns and disposal separately on named browser/device combinations. Use the existing [proposed performance gates](engine.md#proposed-performance-gates-still-unmeasured), which remain unmeasured targets.
- Compare slowdown at 0.5x, 0.75x and 1x on piano, drums and vocals; listen for attack smearing, stereo changes and loop seams. Real listening complements authored fixtures.

No new engine tests or browser/audio captures were run in this research pass; only the helper calculation above was executed. Production readiness remains unverified.
