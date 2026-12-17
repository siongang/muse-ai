# UI design language and iteration

The user rejected the current visual treatment after reviewing the specimens. The old studio, black/zinc/cyan token pass, separate piano card page and earlier whole-workspace mockups are **not approved designs**. Existing studio code remains a functional integration host. Preserve its behavior while reconsidering the appearance of every UI element.

## How we iterate

Work on one component family per feedback round. The 16 December [song study review](research/song-study/README.md) brings the piano keyboard and MIDI roll forward. Compare them on the same passage in the import and playback workflow. Show two or three materially different treatments of a component using identical content and states. Do not regenerate a complete platform for every round or present a recolored version as a new design.

Compare the treatments directly with the supplied references. Collect feedback on the concrete component, refine the preferred details and record the decision here. Change shared tokens when the comparison supports it; then integrate that reviewed component in a small PR. Check a small assembled context between rounds so individually attractive pieces do not become an inconsistent system. Full workspace composition and Practice/Study navigation follow the component work.

Design fixtures can precede engine/model features. Clearly identify authored waveforms, simulated transport, sample analysis and unsupported behavior. Technical checks and geometry measurements do not establish that the user accepts the design.

For each review, record: component and revision; reference details borrowed; options shown; user feedback and retained/rejected details; next refinement and linked ticket. Record uncertainty as open rather than inventing approval. Keep earlier captures as history.

## Reference board

These are user-supplied visual references, not instructions to implement every feature shown. Borrow concrete visual relationships, control geometry and information hierarchy. Logos, product names and unrelated production features are not requirements.

![Supplied slate DAW with colored clip surfaces and dense controls](research/practice-study/images/slate-daw-reference.png)

Compare the medium-gray control surfaces, strong separation between controls and content, pastel clip fills with dark waveform ink, rectangular groups, readable numeric displays and stereo lanes. The software/version is not independently identified by this document.

![Practice Room with dedicated transport and rhythm strips](research/practice-study/images/practice-room-lanes.png)

Compare the warm neutral canvas, broad differently colored waveform envelopes, direct mute/solo/gain controls, distinct light transport and yellow rhythm strip. Evaluate texture separately from typography and geometry; it must not obscure data or text.

![Practice Room groove menu](research/practice-study/images/practice-grooves.png)

Compare groove selection adjacent to the metronome, menu organization and readable values. Showing this fixture does not imply that groove playback is implemented.

![Ableton arrangement and selected note detail](research/practice-study/images/ableton-arrangement.png)

Compare flat geometry, aligned lanes, thin musical grids, precise controls and arrangement above selected note detail. Advanced routing and sends are not necessary to reproduce the useful visual relationships.

![OrbKord keyboard, staff and chord detail](research/practice-study/images/orbkord-play.png)

Compare piano key proportions and active-note contrast, chord spelling, staff legibility and linked representations. Review the keyboard as its own component before choosing its panel placement.

![OrbKord passage analysis](research/practice-study/images/orbkord-study.png)

Compare the chord ribbon, restrained note emphasis, voice-leading marks and adjacent evidence. Review roll, pitch staff and chord detail in small subrounds. Full score engraving and automated explanations remain separate capabilities.

![Moises library and tool navigation](research/practice-study/images/moises-home.png)

Compare file hierarchy, source reuse and navigation. This image shows Home, not its stem player. Product launch cards do not dictate the playing workspace.

## Component review tickets

[MUS-22](https://linear.app/music-ai-platform/issue/MUS-22/iterate-the-ui-language-through-component-reviews-and-a-living-design) coordinates the living lab and shared decisions. The project is [UI design iteration and component integration](https://linear.app/music-ai-platform/project/ui-design-iteration-and-component-integration-9da0886b9aec).

| Family | Review includes | Ticket |
|---|---|---|
| Waveforms and tracks | Envelope/clip treatments, stereo/mono, silence/transients, track colors, row height, header placement, mute/solo/gain/pan | [MUS-48](https://linear.app/music-ai-platform/issue/MUS-48/iterate-waveform-rendering-track-rows-and-mixer-controls) |
| Controls and transport | Buttons/icons, fields/units, menus/selects, toggles/sliders, time/bar readouts, play/pause/stop/seek, speed/pitch | [MUS-49](https://linear.app/music-ai-platform/issue/MUS-49/iterate-buttons-fields-menus-and-transport-controls) |
| Piano keyboard | Key proportions, range, labels/spelling, contrast, key-down versus pedal-held state, audition affordance | [MUS-50](https://linear.app/music-ai-platform/issue/MUS-50/iterate-piano-keyboard-geometry-labels-and-active-note-states) |
| Note representations | Roll, pitch staff and chord ribbon/detail in separate focused subrounds; active/selected/held notes and uncertainty | [MUS-51](https://linear.app/music-ai-platform/issue/MUS-51/iterate-piano-roll-pitch-staff-and-chord-detail-presentation) |
| Timeline and rhythm | Seconds/beats/bars, selection versus loop, handles/numeric entry, snap, count-in, click/groove selection | [MUS-52](https://linear.app/music-ai-platform/issue/MUS-52/iterate-ruler-range-selection-loop-and-metronomegroove-ui) |
| Library and import | Source/file rows, opening/importing audio/video/MIDI, processing/retry/empty states, title/navigation | [MUS-53](https://linear.app/music-ai-platform/issue/MUS-53/iterate-library-media-import-and-processing-state-ui) |
| Panels and video | Video controls, inspector typography, popovers, open/close/resize, buffering/unavailable and narrow layouts | [MUS-54](https://linear.app/music-ai-platform/issue/MUS-54/iterate-video-inspector-and-workspace-panel-chrome) |

[MUS-23](https://linear.app/music-ai-platform/issue/MUS-23/add-optional-video-and-detail-docks-to-the-original-stems-workspace) integrates reviewed panel designs. [MUS-29](https://linear.app/music-ai-platform/issue/MUS-29/mount-note-roll-keyboard-and-staff-as-reusable-studio-details) integrates reviewed note views. [MUS-25](https://linear.app/music-ai-platform/issue/MUS-25/validate-component-arrangements-before-choosing-navigation) compares assembled arrangements. Technical state/engine tickets can proceed with fixtures when their behavior does not assume a visual choice; the coordinator is not a blanket blocker for all implementation.

## Qualities to evaluate

Use clear control surfaces, meaningful density, readable labels/numbers and aligned musical information. Let colors identify tracks, notes and interaction state consistently. Compare waveform ink on a neutral lane against dark ink on colored clips. Review hierarchy, geometry, typography and interaction together; avoid relying on accent changes, rounded cards or decorative effects to distinguish candidates.

Palette, typography, control geometry, icon treatment, waveform style, header width, row height and panel placement remain open. The measured 200 px headers, 64 px rows and 32 px ruler are historical measurements, not fixed requirements. Keep numerical/time displays aligned and labels legible when testing a denser treatment. Selection, armed loop and playhead must remain distinguishable beyond color alone.

A component receives state and emits intent. Its location does not own playback. Closing notes/video hides a view; muting and source switching are explicit. Selection, loop, zoom and audible source remain independent. Avoid coupling a design iteration to a backend/model change or a second clock.

## States and review evidence

| Piece | Relevant visible states |
|---|---|
| Transport/controls | Ready, starting, playing, paused, buffering, failed, interrupted, focus, pressed, disabled |
| Waveform/track | Normal, selected, muted, soloed, loading, unavailable, silent/quiet passage, long name |
| Ruler/loop | Seconds, beats, measures, free/snapped ranges, corrected/uncertain grid, unsupported region |
| Rhythm | Off, free click, following song, count-in, selected groove, unavailable |
| Keys/roll/staff | Empty/invalid payload, active/held/retriggered pitches, selected notes, register extremes |
| Video/panels | Docked, expanded, hidden, resizing, buffering, unsupported embed |
| Analysis | Loading, unavailable, uncertain alternatives, selected evidence |
| Library/import | Empty, local-only, uploading, processing, ready, unsupported, failed/retry |

Use matching viewport sizes and the same fixture across variants. Show normal and relevant exceptional states, keyboard focus, readable contrast, long labels and narrow layouts. For time data compare overview and phrase zoom with real-looking variable peaks; never pass repeated decorative waves off as measured audio. Test integrated code for source, playback position, mix and loop preservation separately from appearance review.

## Current decision record

- The current visual treatment is rejected; prior preference for preserving the old palette is superseded.
- Component-by-component iteration is the chosen process. No replacement palette, typeface or complete workspace composition is accepted yet.
- The first release focuses on importing a song, seeing chord estimates and exploring individual notes. Review keyboard geometry first, then roll and chord legibility. Keep sheet music and further track design rounds for later.
- On 16 December the user rejected the [first song study pass](research/song-study/README.md#first-review) for its prominent grid, oversized controls and chord cells, awkward gaps in the readout and palette. The user accepted the [second Stage and Roll pass](research/song-study/README.md#second-review) for the piano MVP. Playhead overlap and chord panel jitter remain open under [MUS-51](https://linear.app/music-ai-platform/issue/MUS-51).
- Earlier design evidence (held local path `design-evidence/README.md`) and `/design-specimens` are historical/unapproved. Their checks remain useful evidence of what was implemented, not visual approval.

First waveform/track review: Colored clips, Warm lanes and Quiet grid are initial conversation comparisons using identical authored stereo peaks and simulated controls. None is accepted yet. MUS-48 records the comparison; refine user feedback before production integration.
