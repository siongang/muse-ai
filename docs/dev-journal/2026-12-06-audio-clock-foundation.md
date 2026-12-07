# Audio clock and scheduling foundation

6 December 2026 · [MUS-57](https://linear.app/music-ai-platform/issue/MUS-57/correct-clip-scheduling-against-the-audio-clock-and-preserve-mix) · isolated implementation on codex/mus-57-clock-foundation

## Decision and scope

Start the engine work by correcting timing and mix continuity in the existing local audio core. Keep the current UI unchanged. The user authorized engine implementation and Linear planning; the existing Shared playback components project owns this work, with MUS-58 for asynchronous lifecycle/loading, MUS-59 for instrument evaluation and MUS-60 for backend/device capabilities. MUS-16 through MUS-21 retain characterization, consolidation, looping, mixing, slowdown and memory work. This change does not adopt a SoundFont library or native audio backend.

The implementation layer is pure TypeScript playback core, with authored unit and browser-render fixtures. There are no React, API or model-library dependencies in scheduling. The graph accepts BaseAudioContext so the same graph can be verified with OfflineAudioContext. Scheduler timing can be injected for deterministic checks; production retains its existing browser timer. These changes preserve provider/job/artifact boundaries.

## Behavior changed

Clock now retains its reached position when stopped and exposes source/context conversions using a fixed playback epoch. Scheduler maps source onsets through that epoch rather than anchoring a delay from the future cursor to the current context time. The reproduced 210 ms clip previously scheduled at 35 ms is now placed at its authored timestamp, including after nonzero seeks.

Each refill revisits currently active, unscheduled clips. After a stall or late buffer arrival, expired clips are skipped and active clips start at their present source offset. Sources keep running behind mute/solo gain controls so unmuting preserves alignment. Initial session loading applies solo policy, and changing volume cannot bypass mute or solo exclusion. Trim offsets past the end of a buffer no longer generate a spurious final millisecond. Track/clip scheduling identities cannot collide through colon separators.

Keeping inaudible sources running trades some processing for immediate mix continuity. The memory/performance work must measure this with realistic track counts before adding source virtualization. The scheduler remains a main-thread look-ahead implementation; this change does not establish uninterrupted playback through arbitrary main-thread stalls or background throttling. Rate 1 audio playback is the verified scope; shared MIDI, pitch-preserving rate changes and loop wraps remain separate tickets.

## Verification

Used Node 22.23.5 through npm's node@22 package. npm ci completed before implementation; esbuild 0.28.2 and playwright-core 1.62.1 were then added as exact development dependencies for repeatable browser audio rendering. They do not enter the app's playback graph or runtime bundle.

- Authored regression fixtures exposed early scheduling, stale paused position, late/stalled offsets, muted-source exclusion, invalid trim playback, ID collisions and initial solo policy before the fixes.
- npm run check passes: lint, TypeScript and 24 unit tests, including 11 new scheduling/mix tests.
- npm run test:audio-render passes 12 production-graph renders in Chrome 158.0.8127.108 on macOS arm64 at 44.1 and 48 kHz. Scenarios cover delayed onsets, source trims/nonzero seek origins, late buffers, stalled refills, cancellation of queued sources and 100 playback epochs with two aligned tracks. Observed peaks are within one frame of expected positions. [Raw render evidence](../evidence/mus-57-audio-render.json).
- npm run build passes production compilation, TypeScript and page generation.
- Browser renders use a controlled clock/refill driver and OfflineAudioContext. They verify generated sample positions, not physical output latency, live timers, driver behavior, MIDI instruments or gapless loop wrapping. No hardware loopback or Safari evidence was collected.

The implementation was reconstructed and revalidated in a clean worktree from the reviewed foundation stack. The original mixed workspace is preserved on the local codex/archive-mixed-2026-12-06 recovery branch. This engine branch excludes design components, prototype routes, MIDI parsing and optional provider experiments. Fresh npm ci, all 24 unit tests, all 12 browser renders and the production build passed in isolation. The frontend CI job now installs Chromium and runs the audio-render check as well. Hardware latency and live scheduling remain unmeasured.

## Next

MUS-58 is ready for deferred resume/fetch/decode and disposal tests. Consolidate transports under MUS-17 after characterization; do not add another independent clock to integrate an instrument. Device/backend capability reporting remains separate from instrument choice and from measured output latency.
