# Revamped audio engine

- Status — Proposed
- Anchor ticket — [MUS-17 · Shared transport](https://linear.app/music-ai-platform/issue/MUS-17)
- Contract — [Shared component contracts](../COMPONENTS.md)
- Baseline — [MUS-57 timing evidence](../dev-journal/2026-12-06-audio-clock-foundation.md) and [PR #14](https://github.com/siongang/music-ai-assistant/pull/14)

## Why

A musician should be able to seek into a passage and hear its recording, stems, transcribed notes and click together. Today the studio schedules recordings and stems, while the preserved piano prototype has its own timing model. Running those players together would leave each responsible for its own playback position and resets. MUS-57 establishes correct audio clip placement and mix continuity at normal speed. The next work builds on that graph and clock.

Playback should be ready when local media is ready. Analysis, UI rendering and network requests proceed independently of the audio deadline. Changing panels must preserve playback position and mix. Playback commands should feel responsive even while the app draws waveforms or processes another result.

## Scope and success

The first integrated milestone is a browser fixture with a recording or aligned stems, MIDI rendered by a deterministic test instrument, and click playing concurrently at normal speed. A user can play, pause, stop, seek, mute and solo while the sources remain aligned. Carry the same source identity into the existing studio when the fixture passes. Deliver synchronized loops, a production piano instrument, pitch-preserving slowdown and large-session hardening through their linked slices below. Native hosting, external monitoring and native device control require separate feasibility evidence.

## Architecture

| Component | Responsibility |
|---|---|
| Session adapter | Convert project artifacts, local files and validated notes into prepared sources with stable identities and explicit offsets from the recording origin. |
| Transport | Own command ordering, the current position, playback state and the mapping from recording time to the audio clock. |
| Scheduler | Turn ranges on the recording timeline into timestamped events for audio, MIDI and click. Track scheduled work by playback generation and cancel obsolete work. |
| Source renderers | Submit Web Audio buffer starts or instrument events against the shared context. Prepare assets, route output, clear queued and active sound, and release resources. |
| Mixer | Apply per-source gain, pan, mute and solo. Make original-versus-stems audition explicit so the default mix avoids doubling the recording. |
| UI | Send transport commands and draw from snapshots. Estimate the audible playhead from output timing where supported, with a context-clock fallback. |

Use one `AudioContext` per active session. Reuse the studio's scheduled buffer playback and mixer. The core accepts validated source descriptors and prepared media through adapters. React, job polling, artifact fetches, audio decoding and sound-bank preparation run outside the render callback. The context and scheduler belong to the session, so renderer or panel remounts cannot create another transport. Implement the interface boundary in MUS-17 after characterizing both players in MUS-16. Keep platform and browser capabilities visible to callers through MUS-60.

### Time, scheduling and mix

Source seconds are stable coordinates relative to the canonical recording. Preserve offsets through import and align derived stems and events to that origin. Beats and bars map onto source seconds through a beat map. The audio context clock schedules actual output.

For a constant-rate playback segment, anchor source position `s0` to context time `c0`. Schedule source time `s` at `c0 + (s - s0) / rate`. A timer can replenish the queue. Each event retains its absolute context timestamp even if a timer wakes late. Use half-open event windows and split them at loop boundaries. Use an explicit occurrence or iteration in event identity when repeating the same source range.

Keep muted audio progressing on the timeline so unmuting remains aligned. After a missed scheduling window, skip expired events and resume active audio at its current offset. Record missed work and monitor main-thread stalls. Move bounded work into an AudioWorklet or worker if benchmarks show that scheduling needs isolation. Keep fetching and decoding outside it.

### Commands and lifecycle

Publish immutable snapshots with playback status, source position, range/rate, mix and actionable errors. Keep session and playback generations distinct so canceling a pending play can still leave correctly identified asset data available.

| Event | Expected behavior |
|---|---|
| Open or replace a session | Invalidate old session work, release its audio nodes and ignore late results. Open the replacement paused. |
| Play | Await the current context and required source readiness. Start all active sources from one anchor and publish playing only after scheduling can start. Concurrent callers share preparation for the same asset. |
| Pause or interruption | Capture the current position, invalidate scheduled output and silence active audio and instrument voices. Require an explicit resume and use the retained position. |
| Stop | Cancel output and return to the session start. |
| Seek | Cancel old output, rebuild at the target and preserve pause versus play intent for settled playback. A seek made during pending play cancels that request. For MIDI, reconstruct instrument state and held notes where supported. |
| Change rate or loop | Re-anchor at the new transport boundary and cancel prior-generation scheduling. Pre-schedule loop wraps and test attacks at both edges. |
| Dispose | Cancel timers, queued work and pending operations, detach listeners and close owned resources exactly once. Late completions cannot publish state or recreate output. |

In the studio engine, initialization and asset preparation share in-flight work. Initialization failure releases the failed context so the next attempt can create another. A failed fetch or decode can be retried with the same asset identity. Session replacement aborts pending fetches and discards late decode results. It retains decoded buffers for asset IDs still referenced by the replacement, provided their URLs have not changed. A different URL invalidates the previous buffer and load.

`play()` resolves to true when playback starts or is already running, resolves to false when the request is superseded, and rejects on failure. Pause and seek invalidate pending play independently of asset preparation. An observed non-running context pauses the transport and retains the position. A subsequent running notification leaves the transport paused until a new play request. Disposal closes the owned context, releases the graph and is terminal for that engine instance.

MUS-58 verifies these transitions with controlled resume, fetch and decode operations. MUS-60 owns live device and system interruption behavior across supported browsers.

### Shared transport at rate 1

MUS-17 implements `SharedTransport` on the studio's existing `AudioEngine`. A project owns the context and the engine. Views subscribe to an immutable snapshot of source seconds, duration, lifecycle status and effective track routing. They can subscribe or unsubscribe during playback without taking ownership of the engine. Snapshot reads are synchronous. Subscriber notifications coalesce in a microtask so seek and session replacement present settled state. Session replacement and disposal retain the cancellation behavior established in MUS-58.

The prepared-source adapter lowers recordings, aligned stems, MIDI note spans and authored click timestamps to scheduled clips with stable source and clip IDs. It hands the engine decoded buffers with the session, so the scheduler uses the existing per-track gain nodes, clock and trim calculation. MIDI note spans arrive with their pedal-resolved sounding ends. The note renderer prepares a buffer before the session is installed. A seek into a held note enters the prepared buffer at the corresponding offset. Production instrument preparation and timestamped voice control remain part of MUS-59. The production transport reports rate 1. MUS-19, MUS-20 and MUS-33 own audition policy, rate changes and beat-following click.

### Loop scheduling

`setLoop` arms a half-open source range within the current session. A range must span at least one 128-frame render quantum at the active context's sample rate. During playback, arming a different loop or seeking outside it cancels queued sources and restarts at the loop start. Clearing the loop preserves the current position. A paused seek can inspect any source position. Play enters the loop at its start if the paused position is outside it. Stop returns to the session start and keeps the loop armed. Replacing the session clears it.

The scheduler derives each wrap directly from the same audio-clock epoch and queues each clip once per occurrence. It bounds clips at the loop end and reconstructs a sounding note by entering its prepared buffer at the corresponding source offset. The 200 ms look-ahead stays in context time. A tick that arrives after its look-ahead expires skips missed audio and catches up within the current occurrence. Pause, seek and loop changes invalidate pending play and previously queued occurrences.

### Instruments and slowdown

The transport owns MIDI timestamps. An instrument adapter prepares its bank, accepts timestamped events, routes each part to the mixer, clears queued and active voices, and disposes resources. Preserve channel, controller and pedal semantics at the adapter edge. Apply CC64 sustain only where note data represents key release, so existing pedal-extended notes keep their timing. For seeking, restore program and controller state. A deliberate retrigger may approximate a held voice. Test its audible result before promising continuity.

Start with the existing synthetic approach as a timing fixture. Compare SpessaSynth SF2 and a sampled piano on the same authored passages, including timestamp accuracy, canceled note-ons, pedal, retrigger, routing, polyphony, memory, CPU, licensing and listening quality. Treat a successful cancellation test after queuing future note-ons as a selection gate.

Evaluate pitch-preserving slowdown separately. Compare candidate stretchers on music and impulses at 0.5×, 0.75× and 1×. Measure algorithm startup delay and align paths to the slowest processing path if required. Keep renderer latency, scheduling look-ahead and device output latency distinct.

## Delivery and acceptance

| Slice | Ticket and gate |
|---|---|
| Rate-1 foundation | [MUS-57](https://linear.app/music-ai-platform/issue/MUS-57) provides absolute scheduling and mix continuity. Retain the offline render regressions. |
| Lifecycle | [MUS-58](https://linear.app/music-ai-platform/issue/MUS-58) covers shared init/preload, stale completion, cancellation, retry and disposal with deferred operation tests. |
| Characterization and shared transport | [MUS-16](https://linear.app/music-ai-platform/issue/MUS-16) captures both baselines. [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17) proves one clock and mixer across sources. [MUS-19](https://linear.app/music-ai-platform/issue/MUS-19) owns mix and audition policy. Retire the second transport after parity. |
| Loops, click and MIDI | [MUS-18](https://linear.app/music-ai-platform/issue/MUS-18) owns seamless transitions. [MUS-33](https://linear.app/music-ai-platform/issue/MUS-33) owns following click and count-in. [MUS-28](https://linear.app/music-ai-platform/issue/MUS-28) owns performance adaptation. [MUS-59](https://linear.app/music-ai-platform/issue/MUS-59) owns instrument evaluation and its integration contract. |
| Practice speed and sustained performance | [MUS-20](https://linear.app/music-ai-platform/issue/MUS-20) owns slowdown and compensation. [MUS-21](https://linear.app/music-ai-platform/issue/MUS-21) owns cache and sustained performance. [MUS-60](https://linear.app/music-ai-platform/issue/MUS-60) owns device capabilities and native feasibility. |

Prerequisites are behavioral. Lifecycle and characterization can proceed alongside fixture development. Consolidation uses known baseline behavior and tested cancellation. Production instrument integration uses the shared transport boundary, while instrument evaluation can run earlier.

## Verification

The rate-1 foundation has offline browser evidence. The following live targets are proposed until MUS-16 records a baseline. Capture browser, sample rate, device and warm/cold state. Use a release build on named Chrome and Safari setups with wired output, then repeat memory and stress checks on a lower-memory device.

| Check | Evidence |
|---|---|
| Audio placement | Authored impulses independently observable per stem, MIDI test onsets and click. Compare expected and rendered sample frames at 44.1 and 48 kHz. Retain the rate-1 tolerance of one frame for deterministic audio clip placement. |
| Lifecycle | Cover concurrent loads, rejected resume/decode, pause/seek during pending play, session replacement, repeated disposal and late callbacks. Assert audible output, published state and resource cleanup where each applies. |
| Responsive interaction | Measure warm play and seek to audible output, p50 and p95 over 30 interactions. Initial target is p95 below 100 ms on wired output. Separate cold decode and output latency. |
| Loop and mix | Run 100 wraps with no missing or doubled attacks and no accumulating drift. Initial target for click-to-reference alignment is p95 below 10 ms after path compensation. Repeat at supported slower rates when available. |
| Load and recovery | Test six tracks during waveform interaction and inject a 150 ms main-thread stall. Capture missed events, gaps, recovery time, peak and retained memory, and disposal. Track hidden-tab effects separately. |

Offline sample-placement tests and live output benchmarks answer different questions. Use a synthetic fixture to isolate engine timing from model error, then listen with real source and stem artifacts. Keep the old integration available until the shared fixture and existing playback behavior pass.

## Alternatives and references

- A browser-first implementation reuses clock, graph and buffer scheduling already available in [Web Audio](https://www.w3.org/TR/webaudio/). A native host becomes a candidate if measured needs such as VST hosting, device routing or monitoring latency justify it.
- Keep preparation and audio processing separate, following the thread ownership described by [Ardour](https://ardour.org/transport_threading.html). Use timestamped, ordered MIDI queues, as illustrated by [JUCE MidiBuffer](https://docs.juce.com/master/classjuce_1_1MidiBuffer.html). These are implementation references rather than runtime dependencies.
- [SpessaSynth WorkletSynthesizer](https://spessasus.github.io/spessasynth_lib/classes/WorkletSynthesizer/) supplies a candidate for instrument rendering and per-channel routing. [Rubber Band integration notes](https://breakfastquay.com/rubberband/integration.html) inform the slowdown and delay measurement experiment.
- The repository's [DAW research](../research/practice-study/daw-engine.md) records the original scheduling audit and implementation comparisons. The [practice engine research](../research/practice-study/engine.md) records stress fixtures and performance hypotheses. This TDD owns the current design.
