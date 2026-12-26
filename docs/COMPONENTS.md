# Shared component contracts

These are target contracts for incremental integration. See the [build plan](PLAN.md) for gaps and [design guide](DESIGN.md) for layout decisions.

## Frontend ownership

The [workspace](../frontend/src/features/workspace) assembles the panels. `SongWorkspace` connects import, revision recovery and the live player. `WorkspaceShell` accepts the same [player interface](../frontend/src/session/player.ts) from the app or a silent story. Keep the shell mounted across view changes. Each view owns its panel sizes and visibility.

The [session](../frontend/src/session) owns the song model, note indexing, harmony, zoom and note selection. Compute a passage once and pass the same notes and time bounds to the roll, staff and keys. Panels receive the data and callbacks they use. Only the player advances playback.

The [design system](../frontend/src/design-system) owns reusable controls, panel resizing and Studio theme variables. Keep musical state out of these controls. Place a feature’s rendering, local CSS and isolated stories together. Stories that combine multiple panels belong with the workspace. ESLint checks the dependency boundaries in both shared layers and the workspace views.

### Studio controls and spacing

Use the [Studio tokens](../frontend/src/design-system/tokens.css) inside the Studio theme or a Storybook canvas. Use the 4 px scale for gaps and padding, with the half step for tight internal alignment. Use steps 2–3 between controls, 4–6 inside panels and 8–12 between sections. Keep breakpoints, artwork proportions, grid tracks and hit areas in feature CSS. Add a swatch or spacing example in [Foundations → Studio](research/studio-home/images/blend-tokens.png) when extending the scale.

Use `ActionButton` for Blend text actions, `IconButton` for named icon actions and `ToggleButton` for independent on/off states. Use `SegmentedControl` for one choice among related options. Its default keeps the Practice treatment. The `blend` appearance shares the same native radio behavior. Feature components own labels and callbacks. Fixtures, comparison switches and simulated submissions belong in Storybook.

### Projects and creation

`/studio` opens `/studio/projects`. [ProjectHome](../frontend/src/features/projects/project-home.tsx) owns live data and navigation. Storybook and the app share the sidebar, header, library controls, rows, cards and [NewProjectDialog](../frontend/src/features/projects/new-project-dialog.tsx). Only the app supplies a [save attempt](../frontend/src/features/projects/create-project.ts). Reuse it for retries in the open dialog, including each track’s upload key. Closing stops the browser wait and refreshes the library. It cannot undo a completed save.

Open original recordings in Practice by project and artifact ID. Use the project editor for mixer sessions and blank projects. Local MIDI stays in tab memory until reload or replacement. For the browser regression check, point `STUDIO_TEST_URL` at a local Studio origin backed by a disposable database and media directory, then run `node tests/project-creation.mjs` from `frontend`. It writes real records and drops selected responses after the server commits.

## Shared song session

[Viewport state](../frontend/src/session/viewports.ts) belongs to the song session. Practice and Study keep separate zoom and pan settings. On entry, keep the saved window when it contains the playhead. Otherwise reveal the current position without seeking or changing the zoom. Clicking the numbered ruler seeks to the exact point in the visible window, including partial measures, and preserves manual pan. Starting playback or seeking from the overview resumes follow in the active view. A wheel gesture ends at a view switch.

Space toggles the shared player in Practice and Study, including after a click on a control. Text entry and import dialogs keep their native keys. Enter activates focused buttons and View checkboxes. Click or drag on the numbered ruler to seek. The horizontal resize cursor indicates scrubbing. A drag previews source time and seeks once on release. The playhead line passes pointer events through to the track. Note selection leaves playback running and never seeks. Escape cancels the drag. The loop marker shares the song's source-time range across views. Drag either end or use the arrow keys for 50 ms steps (Shift for 500 ms). Editing keeps the current armed state. The gray marker turns amber on Loop and keeps its endpoints when switched off. Zooming out stops at the whole clip.

Focus the timeline for keyboard controls. Left and right pan by a quarter window, plus and minus zoom, and Home follows the playhead. Sliders and notes retain their own keyboard actions. Run `WORKSPACE_URL=http://localhost:3000/workspace node tests/workspace-roundtrip.mjs` from `frontend` against a production build to exercise playback and view switching.

One session owns project and source identity, selected result revisions, source time, playback status, speed, mix, selected passage and armed loop. Practice and Study can each retain a viewport, panel sizes, visible hints and focus. On entry, reveal the current passage without seeking. A view change must never restart pending playback, submit a second job or reset the mix.

- Muting, soloing and restoring a backing mix affect audio only. Hiding keys, chords, staff or video affects presentation only. A display change never switches original audio to MIDI.
- A source can expose available operations while analysis runs. Associate each completion with its source and revision. Keep late results from replacing another song or a correction. Allow independent retry.
- Read chord lane, chart and live cues from the same intervals. Keep explicit unknown spans. Map score events back to note IDs and source seconds. Quantization for legibility never rewrites performance timing.
- Save corrections as project-scoped revisions over the original evidence. Preserve prior revisions and support undo. A saved idea refers to a passage and its evidence, with independent tags and annotations.
- Bind each chat request to the selected passage and evidence revision. Keep suggested voicings separate from recorded notes and restore playback context after audition.

## Domain identity and time

A song is the user-facing recording context. Initially adapt the existing Project plus selected source artifact instead of immediately adding a parallel Song database. Keep multiple result revisions linked to that source. A selected job identifies one result, not the whole song. Stable artifact IDs, project scope and schema versions cross the network boundary.

Source seconds begin at the canonical recording origin. Retain original-to-canonical media offsets and stem alignment. Never trim silence without recording the mapping. Note times, beats, video and loops map to source seconds. Musical time is a separate mapping with explicit meter grouping, pickups and unsupported regions. UI position, selected range, armed loop and viewport are independent. Ranges are [start, end).

## Transport

See the [audio engine TDD](tdd/audio-engine.md) for implementation boundaries, lifecycle behavior and verification.

Commands are load, play, pause, stop, seek(sourceSeconds), setRate, setLoop(range or null), setMix, auditionSource and dispose. Validate finite inputs, rate bounds and valid ranges. The published snapshot contains status, source position, rate, loop, audible source, duration and error. The audio clock and scheduler own progression. React subscribers receive snapshots. Renderers paint from clock state and do not advance it.

One mounted transport coordinates local audio, stems, notes and click. Source switching retains position and uses explicit gain policy. Stop returns to the declared start, pause retains position and seek reconstructs notes held at destination. Pending play has a cancellation generation. Rate changes, loop edits, seek and dispose invalidate stale events. Missing/buffering media is a visible state. Audio context interruptions pause safely and have a defined resume path.

Use the existing engine graph for mixing and scheduling. The [timing foundation](dev-journal/2026-12-06-audio-clock-foundation.md) defines source and context time. The [shared transport](dev-journal/2026-12-06-shared-transport.md) supplies snapshots and subscriptions. Check engine capabilities before exposing rate and audition controls. An official hosted player may have coarser timing than aligned local media. Declare that limitation per source.

## Views and media boundary

| Component | Receives | Emits |
|---|---|---|
| Track lanes | Aligned source descriptors, peaks, viewport, transport snapshot, mix | Seek, select, mix change |
| MIDI roll | Validated notes, pedal semantics, viewport and selection | Seek, select note/range, zoom intent |
| Keys/staff | Active pitches, spelling/display split, paused position | Optional note audition |
| Video dock | Media descriptor, offset, transport snapshot, presentation state | Visibility, mirror, expand, explicit playback error |
| Rhythm | Beat map revision, click/groove settings and snapshot | Count-in, click gain, snap and groove choice |
| Passage inspector | Selected source/result revision, range and evidence | Replay range, audition notes, save phrase |

Fetching, job polling and artifact decoding occur at an adapter edge. Components receive validated data without model-library knowledge, raw storage paths or database sessions. No renderer creates inference work during render or on every playhead tick. Capability controls are available, unavailable, queued, running, ready, empty or failed. Their state never determines whether the original can play.

## Beat map

The version 1 rhythm map carries a revision, provenance, ordered runs of trusted beat anchors, and meter changes tied to anchor IDs. Each run starts at an explicit integer pulse coordinate. Adjacent anchors within a run represent successive pulses. Between runs there is no interpolation or extrapolation. Pulse coordinates are independent of bar labels and may start before zero for a pickup.

Each meter describes its notated denominator and the number of those units in each pulse. Two pulses grouped as `[3, 3]` over eighth notes represent 6/8. An explicit unknown meter clears this information while preserving known pulse times. A bar start is usable only when its downbeat is explicitly marked in the current supported run and meter segment. Meter changes and gaps never imply a bar number.

Keep estimated artifacts immutable and record corrections as revisions. Saved source ranges retain their endpoints after a map correction unless explicitly re-snapped. See [rhythm research](research/practice-study/rhythm.md) for fixtures and click semantics.

The metronome adapter prepares follow-mode clicks at authored beat anchors. It uses explicit downbeats for accents and interpolates subdivisions only inside a supported run with known grouping and bar phase. Fixed mode takes BPM in pulses per minute and an explicit grouping. Both produce click clips on the shared transport with their own gain. Muting a click track cancels its queued sources and skips its pulses until it is enabled again.

A prepared count-in is one bar ending at a selected pulse. Follow mode requires supported anchors for the complete bar and uses their timing. Fixed mode uses its declared tempo and grouping. The shared transport holds the source playhead at the target during the lead-in and starts the song on the same audio clock. Repeated count-in applies at loop wraps when the loop starts at that target. A running seek does not insert an initial count-in. A click muted during count-in becomes silent immediately. The song keeps its scheduled entry.

## Notes and confidence

The [song study candidate](tdd/song-study.md) reads one local MIDI sequence or an audio job’s versioned note events. Its chord labels are local estimates that can span a passing tone. The lit keys and MIDI roll always reflect individual note times. Selecting a note for inspection leaves the transport at its current time.

The working tree adds schema v1 PerformanceNotes with duration, stable result-local IDs, pitches, starts, ends, velocity, sustain and note-end semantics. Apply CC64 extension only to key_release offsets. Keep unknown and pedal_extended distinct. MIDI export tempo is not detected tempo. Zero notes is valid. Confidence may be null. Old amplitude values must not appear as accuracy. Identify source artifact, selected note artifact and analysis revision separately.

## Persistence

A saved phrase has owner/project, source artifact, source endpoints, name/tags, selected analysis and beat revisions and optional mix, rate, count-in and visible cues. Reopen paused. An analysis rerun does not replace a saved exercise. A groove stores cut, selected stems/mix, optional meter/bar count/map revision and seam treatment. A retained audio render has its own artifact row and lineage. Source deletion has an explicit dependent-content policy. Recording a take adds source offset and capture latency metadata. See the API guide for current persistence versus planned services.

## Contract verification

Use fixture-driven checks before final composition. Cover no notes, invalid schema, unavailable providers, missing media, held/retriggered notes, changing tempo, compound meter, pending playback cancellation, duplicate jobs and disposal. Then verify with a real provider and a real recording separately. Timeline views use the same clock and source origin across all panel arrangements. Measure exact local audio timing independently of visuals and automatic model error.
