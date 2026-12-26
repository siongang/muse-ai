# UI design language and iteration

## Workspace direction

Design for an intermediate or experienced pianist using a desktop at a desk or a laptop on a music stand. Projects is the Studio home. The library lets players resume a song, explore demos or start a project. Vocabulary eventually collects ideas across songs. Keep one song open while moving between Practice and Study.

**Practice opens first.** Anchor the multitrack timeline below an area for resizable, collapsible tools. With a performance video, try a keyboard and chord cues on the left and synchronized video on the right. With solo piano, give the musical guide the available width. Collapse all tools for playing by ear. Keep the transport within reach in every arrangement.

- Align a section strip, chord changes and a beat/bar ruler with the waveforms. Show source time when the meter is unclear. Make the loop, selection and moving playhead visually distinct.
- Use the supplied Practice Room reference for broad pastel envelopes on warm neutral lanes, compact mute, solo and gain controls, and a clear separation between transport and rhythm controls. Keep each instrument identifiable when muted. Compare geometry, contrast and density before choosing colors.
- Offer chord changes aligned to tracks, large live cues, and a sectioned chart for reading ahead. Compare the same passage from piano distance. Avoid shifting neighboring controls when symbols change.
- Selecting a clip identifies the part and passage. Compare an optional compact note preview with opening that selection in Study. Changing representation must leave the audible mix intact.

**Study gives the passage more space.** Switch between a detailed piano roll and scrolling notation where available. Show the keyboard and a collapsible inspector on demand. The inspector connects chord detail, corrections and contextual questions to the selection. Keep note inspection usable even when chat or notation is unavailable.

## How we iterate

Start with waveform and track rows, then transport and rhythm controls. Reuse the Stage and Roll MVP's behavior as a regression reference. Review keyboard, chord, notation, video and navigation components in the shared song context, following the [build plan](PLAN.md).

Compare two or three treatments of one family with identical content and states. Refine the preferred details with the user, record the decision below and integrate one reviewed piece at a time. Check small assembled contexts between rounds. Test existing Study links throughout the migration. Validate the complete round trip with pianists under MUS-25.

Record the component revision, references, alternatives, feedback, retained or rejected details, next step and ticket. Identify authored peaks, simulated transport and unsupported analysis in fixtures. Check playback behavior separately from visual approval.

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
| Note representations | Roll, scrolling grand staff, chord lane, chart and live cues in separate reviews; active/selected/held notes and uncertainty | [MUS-51](https://linear.app/music-ai-platform/issue/MUS-51/iterate-piano-roll-pitch-staff-and-chord-detail-presentation) |
| Timeline and rhythm | Seconds/beats/bars, selection versus loop, handles/numeric entry, snap, count-in, click/groove selection | [MUS-52](https://linear.app/music-ai-platform/issue/MUS-52/iterate-ruler-range-selection-loop-and-metronomegroove-ui) |
| Library and import | Source/file rows, opening/importing audio/video/MIDI, processing/retry/empty states, title/navigation | [MUS-53](https://linear.app/music-ai-platform/issue/MUS-53/iterate-library-media-import-and-processing-state-ui) |
| Panels and video | Video controls, inspector typography, popovers, open/close/resize, buffering/unavailable and narrow layouts | [MUS-54](https://linear.app/music-ai-platform/issue/MUS-54/iterate-video-inspector-and-workspace-panel-chrome) |

[MUS-23](https://linear.app/music-ai-platform/issue/MUS-23/add-optional-video-and-detail-docks-to-the-original-stems-workspace) integrates reviewed panel designs. [MUS-29](https://linear.app/music-ai-platform/issue/MUS-29/mount-note-roll-keyboard-and-staff-as-reusable-studio-details) integrates reviewed note views. [MUS-25](https://linear.app/music-ai-platform/issue/MUS-25/validate-component-arrangements-before-choosing-navigation) compares assembled arrangements. Technical state/engine tickets can proceed with fixtures when their behavior does not assume a visual choice; the coordinator is not a blanket blocker for all implementation.

## Qualities to evaluate

Use clear control surfaces, meaningful density, readable labels/numbers and aligned musical information. Let colors identify tracks, notes and interaction state consistently. Compare waveform ink on a neutral lane against dark ink on colored clips. Review hierarchy, geometry, typography and interaction together; avoid relying on accent changes, rounded cards or decorative effects to distinguish candidates.

Palette, typography, control geometry, icon treatment, waveform style, header width, row height and exact panel sizes remain open. The measured 200 px headers, 64 px rows and 32 px ruler are historical measurements, not fixed requirements. Keep numerical/time displays aligned and labels legible when testing a denser treatment. Selection, armed loop and playhead must remain distinguishable beyond color alone.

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

- **Panel borders** ([MUS-54](https://linear.app/music-ai-platform/issue/MUS-54)). Keep the full resize target along each edge. On hover, change only the cursor. Keep a visible focus line for keyboard users.

- **Study chords** ([MUS-51](https://linear.app/music-ai-platform/issue/MUS-51), [MUS-52](https://linear.app/music-ai-platform/issue/MUS-52)). Use Harmony (B) with the Muse palette. Pair graphite chord cells and an amber current chord with the blue piano roll. Show the chord symbol with a Roman numeral when the estimated key supports it. Leave the second line blank when the function is uncertain. DuET supplies estimated measure intervals and meter, so mark the mean quarter-note rate as approximate and preserve gaps. Click anywhere on the numbered ruler to seek continuously, even between beats. Practice uses the same graphite and amber cells in one row. When space is tight, omit the function, then show a smaller complete symbol, then a block with details on hover or focus. The [Storybook comparison](../frontend/src/features/timeline/chord-review.stories.tsx) uses a silent excerpt with authored sections. Keep example section labels out of the live timeline.
- **Loop marker**. The compact desktop ruler stacks 18 px for labels and the playhead cap above a 12 px loop strip. Inward-pointing grips sit flush with the strip. Keep the range gray until armed. Match the active transport button and the ruler marker in amber. Either end can be adjusted before or during a loop. Only the end handles resize the range. The rest of the ruler still seeks continuously.

- **Practice track header**. Use A, with the raised graphite surface and blue instrument tile. Separate zoom controls from track controls with a fine divider aligned to the bottom of the ruler. Keep the recording track at 96 px. The [recording comparison](../frontend/src/features/workspace/workspace-shell.stories.tsx) pairs a raised graphite track and blue source icon with a darker alternative using a blue edge. Fit shows the whole song and preserves playback position. Keep the dark alternative in the comparison story.
- **Compact Practice tracks** ([MUS-48](https://linear.app/music-ai-platform/issue/MUS-48)). The user rejected a waveform stretched to fill the editor, the key and pedal readout strip and the bottom status text. Try one 96 px Studio track (`--muse-track-height`) for audio and two track heights for the Practice piano roll. Study keeps its expandable roll. Offer the playable keyboard as soon as an original opens, with **Transcribe piano** in the header. Keep Study disabled until a transcription contains piano notes. A ready result enables Study without interrupting playback. MIDI files already have notes and open in either view. Both views use **View → Staff** for passage notation. Review this pass on a recording before extending the layout to stems.

- **Projects uses Blend.** In the [MUS-53](https://linear.app/music-ai-platform/issue/MUS-53) review the user chose A’s demo shelf and project rows over the compact inspector and cover grid. The colour review kept C’s peach action on the Practice graphite canvas with a recessed sidebar, blue selection and links, and amber stars. Use the [home tokens](../frontend/src/design-system/tokens.css) and the Foundations → Studio swatches. Keep Projects, Demo projects, Notifications and Download for Mac in the rail. The comparison controls belong to Storybook only. Keep the existing Practice and Study treatments. Compare the [previous home](research/studio-home/images/original-1280.png) and [Blend](research/studio-home/images/projects-1280.png) at the same viewport. The [Studio → Home stories](../frontend/src/features/projects/studio-home.stories.tsx) use illustrated covers and sample projects.
- **New project uses Guided (B).** In the MUS-53 review the user chose a source picker followed by setup. Offer Choose a file, Paste a link, Try a sample and Start empty. Choose a file shows the [drop zone](research/studio-home/images/drop-637.png). Open the native picker only when the player activates that zone. Preserve the project name when going back. Keep Quick start and Side panel in Storybook for comparison. The Blend home preview opens Guided without comparison controls. File selection reads metadata only, links stay local and the final step previews the result. Saving, processing and retry remain separate from this design comparison.
- **Live Projects.** [Studio home](research/studio-home/images/live-projects.png) uses the same controls with saved projects and playable demos. The [source picker](research/studio-home/images/live-guided.png) offers one original recording, several audio tracks, a local MIDI file, a link, the demo or a blank project. Keep the selected source and name visible on [retry](research/studio-home/images/live-retry.png). Preserve the accessible navigation labels and search focus at [390 px](research/studio-home/images/live-narrow.png).

- Practice and Study are the two song views. The timeline anchors Practice. Keep **A · Current** as the Studio baseline. In the [MUS-22](https://linear.app/music-ai-platform/issue/MUS-22) Practice comparison at `254f761`, the user preferred A and prioritized reusable components and shared foundations. **B · Modern** remains a Storybook experiment. The [Studio tokens](../frontend/src/design-system/tokens.css) define the silver transport, dark panels, blue note lanes, amber highlights and keyboard states. Keep new visual variants in Storybook for comparison.
- The old studio, first token specimens and card-based piano shell remain historical references. The earlier song study review covers the piano MVP.

- On 16 December the user rejected the [first song study pass](research/song-study/README.md#first-review) for its prominent grid, oversized controls and chord cells, awkward gaps in the readout and palette. The user accepted the [second Stage and Roll pass](research/song-study/README.md#second-review) for the piano MVP. Playhead overlap and chord panel jitter remain open under [MUS-51](https://linear.app/music-ai-platform/issue/MUS-51).
- Earlier design evidence (held local path `design-evidence/README.md`) and `/design-specimens` are historical/unapproved. Their checks remain useful evidence of what was implemented, not visual approval.

The first [MUS-48](https://linear.app/music-ai-platform/issue/MUS-48) review compared Colored clips, Warm lanes and Quiet grid with identical authored stereo peaks and simulated controls. The user chose to carry the Studio clip treatment into Practice. Original shows dark waveform ink on the blue clip. MIDI shows the piano roll. The overview follows the same choice. Study keeps the roll when notes exist. The Audio Only and Transcribed stories use silent sample peaks. Review real recordings separately, including quiet passages, before extending this treatment to multiple stems.
