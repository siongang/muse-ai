# Linear projects and initial backlog

For the integrated Practice and Study beta, see the [roadmap](../PLAN.md#product-milestones) and [current Linear issues](https://linear.app/music-ai-platform/team/MUS/all). The ticket tables below describe the original planning wave.

Use [current execution order and worktree ownership](../PLAN.md#current-execution-order-and-worktree-ownership) for the engine/design split. MUS-57 owns the isolated timing PR, MUS-58 lifecycle/loading safety, MUS-59 instrument evaluation and MUS-60 device/backend capabilities. The older ticket tables below are the initial snapshot; Linear owns live state.

Created 6 December 2026 in Music-ai-platform (MUS). Linear owns ongoing execution state. This file and backlog.json are the initial planning snapshot. Descriptions include problem, scope, layers, starting paths, acceptance checks and validation. Dependencies are linked in Linear. No estimates, deadlines or assignees were imposed.

## Initial UI design review sequence

The user rejected the current visual treatment after the first specimen pass. [MUS-22](https://linear.app/music-ai-platform/issue/MUS-22/iterate-the-ui-language-through-component-reviews-and-a-living-design) now coordinates component-by-component reviews in [UI design iteration and component integration](https://linear.app/music-ai-platform/project/ui-design-iteration-and-component-integration-9da0886b9aec). The initial JSON snapshot remains historical; it is not rewritten as a live status tracker.

| Ticket | Review family |
|---|---|
| [MUS-48](https://linear.app/music-ai-platform/issue/MUS-48/iterate-waveform-rendering-track-rows-and-mixer-controls) | Waveforms, track rows and mixer controls — first comparison |
| [MUS-49](https://linear.app/music-ai-platform/issue/MUS-49/iterate-buttons-fields-menus-and-transport-controls) | Buttons, fields, menus and transport |
| [MUS-50](https://linear.app/music-ai-platform/issue/MUS-50/iterate-piano-keyboard-geometry-labels-and-active-note-states) | Piano keyboard |
| [MUS-51](https://linear.app/music-ai-platform/issue/MUS-51/iterate-piano-roll-pitch-staff-and-chord-detail-presentation) | Roll, pitch staff and chord detail |
| [MUS-52](https://linear.app/music-ai-platform/issue/MUS-52/iterate-ruler-range-selection-loop-and-metronomegroove-ui) | Ruler, selection, loop, click and groove UI |
| [MUS-53](https://linear.app/music-ai-platform/issue/MUS-53/iterate-library-media-import-and-processing-state-ui) | Library, import and processing states |
| [MUS-54](https://linear.app/music-ai-platform/issue/MUS-54/iterate-video-inspector-and-workspace-panel-chrome) | Video, inspectors and panel chrome |

Use two or three focused alternatives, user feedback, refinement and small component integrations. Inspect a small assembled context between rounds. Existing MUS-23/MUS-29 own integration; MUS-25 owns assembled arrangement evaluation. Technical state work need not wait for every UI family. The old palette and dimensions are open to change. See [DESIGN.md](../DESIGN.md) for fixtures, state coverage and the decision record.

## Initial readiness snapshot

[MUS-5](https://linear.app/music-ai-platform/issue/MUS-5/split-the-current-working-tree-into-reviewable-changes) inventories and splits the current work. [MUS-22](https://linear.app/music-ai-platform/issue/MUS-22/extract-original-studio-tokens-and-reference-component-specimens) now coordinates the revised UI component reviews; its earlier original-style specimen pass is not approved. Early model/platform discovery is [MUS-35](https://linear.app/music-ai-platform/issue/MUS-35/compare-beat-and-downbeat-providers-on-an-annotated-corpus) and [MUS-42](https://linear.app/music-ai-platform/issue/MUS-42/establish-hosted-video-capabilities-before-committing-the-import-flow). Playback characterization follows the preserved inventory through [MUS-16](https://linear.app/music-ai-platform/issue/MUS-16/characterize-the-existing-studio-and-piano-players).

## [Reliable foundations and releases](https://linear.app/music-ai-platform/project/reliable-foundations-and-releases-bee7c2742566)

A new contributor can provision, check and safely run the platform. Jobs recover predictably and recordings survive redeployment.

| Ticket | Outcome | Phase | Blocked by |
|---|---|---|---|
| [MUS-5](https://linear.app/music-ai-platform/issue/MUS-5/split-the-current-working-tree-into-reviewable-changes) | Split the current working tree into reviewable changes | First | — |
| [MUS-6](https://linear.app/music-ai-platform/issue/MUS-6/fix-frontend-lint-and-provide-one-reproducible-check-command) | Fix frontend lint and provide one reproducible check command | First | [MUS-5](https://linear.app/music-ai-platform/issue/MUS-5/split-the-current-working-tree-into-reviewable-changes) |
| [MUS-7](https://linear.app/music-ai-platform/issue/MUS-7/enforce-meaningful-checks-in-pull-requests) | Enforce meaningful checks in pull requests | First | [MUS-6](https://linear.app/music-ai-platform/issue/MUS-6/fix-frontend-lint-and-provide-one-reproducible-check-command) |
| [MUS-8](https://linear.app/music-ai-platform/issue/MUS-8/bootstrap-and-upgrade-the-database-through-migrations) | Bootstrap and upgrade the database through migrations | First | [MUS-5](https://linear.app/music-ai-platform/issue/MUS-5/split-the-current-working-tree-into-reviewable-changes) |
| [MUS-9](https://linear.app/music-ai-platform/issue/MUS-9/centralize-job-submission-across-http-and-agent-tools) | Centralize job submission across HTTP and agent tools | First | [MUS-5](https://linear.app/music-ai-platform/issue/MUS-5/split-the-current-working-tree-into-reviewable-changes) |
| [MUS-10](https://linear.app/music-ai-platform/issue/MUS-10/claim-jobs-atomically-and-publish-one-result-per-execution) | Claim jobs atomically and publish one result per execution | First | [MUS-8](https://linear.app/music-ai-platform/issue/MUS-8/bootstrap-and-upgrade-the-database-through-migrations), [MUS-9](https://linear.app/music-ai-platform/issue/MUS-9/centralize-job-submission-across-http-and-agent-tools) |
| [MUS-11](https://linear.app/music-ai-platform/issue/MUS-11/finish-artifact-first-migration-in-the-original-studio) | Finish artifact-first migration in the original studio | First | [MUS-5](https://linear.app/music-ai-platform/issue/MUS-5/split-the-current-working-tree-into-reviewable-changes) |
| [MUS-12](https://linear.app/music-ai-platform/issue/MUS-12/deploy-restricted-staging-with-durable-media-and-backups) | Deploy restricted staging with durable media and backups | Next | [MUS-7](https://linear.app/music-ai-platform/issue/MUS-7/enforce-meaningful-checks-in-pull-requests), [MUS-8](https://linear.app/music-ai-platform/issue/MUS-8/bootstrap-and-upgrade-the-database-through-migrations), [MUS-10](https://linear.app/music-ai-platform/issue/MUS-10/claim-jobs-atomically-and-publish-one-result-per-execution), [MUS-11](https://linear.app/music-ai-platform/issue/MUS-11/finish-artifact-first-migration-in-the-original-studio) |
| [MUS-13](https://linear.app/music-ai-platform/issue/MUS-13/authorize-project-job-and-artifact-access-before-public-uploads) | Authorize project, job and artifact access before public uploads | Later | [MUS-12](https://linear.app/music-ai-platform/issue/MUS-12/deploy-restricted-staging-with-durable-media-and-backups) |
| [MUS-14](https://linear.app/music-ai-platform/issue/MUS-14/bound-upload-and-job-resource-consumption) | Bound upload and job resource consumption | Later | [MUS-12](https://linear.app/music-ai-platform/issue/MUS-12/deploy-restricted-staging-with-durable-media-and-backups) |
| [MUS-15](https://linear.app/music-ai-platform/issue/MUS-15/add-job-observability-and-artifact-retention) | Add job observability and artifact retention | Later | [MUS-12](https://linear.app/music-ai-platform/issue/MUS-12/deploy-restricted-staging-with-durable-media-and-backups) |

## [Shared playback components](https://linear.app/music-ai-platform/project/shared-playback-components-a50388d4d427)

One tested transport drives stems, notes and rhythm while remaining independent of the final layout.

| Ticket | Outcome | Phase | Blocked by |
|---|---|---|---|
| [MUS-16](https://linear.app/music-ai-platform/issue/MUS-16/characterize-the-existing-studio-and-piano-players) | Characterize the existing studio and piano players | First | [MUS-5](https://linear.app/music-ai-platform/issue/MUS-5/split-the-current-working-tree-into-reviewable-changes) |
| [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17/define-and-adapt-the-shared-transport-interface) | Define and adapt the shared transport interface | First | [MUS-16](https://linear.app/music-ai-platform/issue/MUS-16/characterize-the-existing-studio-and-piano-players) |
| [MUS-18](https://linear.app/music-ai-platform/issue/MUS-18/schedule-seamless-local-loops-and-discontinuities) | Schedule seamless local loops and discontinuities | Next | [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17/define-and-adapt-the-shared-transport-interface) |
| [MUS-19](https://linear.app/music-ai-platform/issue/MUS-19/share-stem-mixing-and-explicit-source-audition) | Share stem mixing and explicit source audition | Next | [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17/define-and-adapt-the-shared-transport-interface), [MUS-11](https://linear.app/music-ai-platform/issue/MUS-11/finish-artifact-first-migration-in-the-original-studio) |
| [MUS-20](https://linear.app/music-ai-platform/issue/MUS-20/evaluate-pitch-preserving-slowdown-and-latency-compensation) | Evaluate pitch-preserving slowdown and latency compensation | Next | [MUS-18](https://linear.app/music-ai-platform/issue/MUS-18/schedule-seamless-local-loops-and-discontinuities), [MUS-19](https://linear.app/music-ai-platform/issue/MUS-19/share-stem-mixing-and-explicit-source-audition) |
| [MUS-21](https://linear.app/music-ai-platform/issue/MUS-21/bound-media-memory-and-render-only-visible-timeline-data) | Bound media memory and render only visible timeline data | Later | [MUS-18](https://linear.app/music-ai-platform/issue/MUS-18/schedule-seamless-local-loops-and-discontinuities), [MUS-19](https://linear.app/music-ai-platform/issue/MUS-19/share-stem-mixing-and-explicit-source-audition) |

## [UI design iteration and component integration](https://linear.app/music-ai-platform/project/ui-design-iteration-and-component-integration-9da0886b9aec)

Iterate the full UI component by component using the supplied references and concrete user feedback. The older table below is an initial snapshot; the updated review sequence above owns current design scope.

| Ticket | Outcome | Phase | Blocked by |
|---|---|---|---|
| [MUS-22](https://linear.app/music-ai-platform/issue/MUS-22/extract-original-studio-tokens-and-reference-component-specimens) | Extract original studio tokens and reference component specimens | First | — |
| [MUS-23](https://linear.app/music-ai-platform/issue/MUS-23/add-optional-video-and-detail-docks-to-the-original-stems-workspace) | Add optional video and detail docks to the original stems workspace | Next | [MUS-22](https://linear.app/music-ai-platform/issue/MUS-22/extract-original-studio-tokens-and-reference-component-specimens), [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17/define-and-adapt-the-shared-transport-interface) |
| [MUS-24](https://linear.app/music-ai-platform/issue/MUS-24/separate-selection-loop-viewport-and-audible-source-state) | Separate selection, loop, viewport and audible source state | Next | [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17/define-and-adapt-the-shared-transport-interface), [MUS-22](https://linear.app/music-ai-platform/issue/MUS-22/extract-original-studio-tokens-and-reference-component-specimens) |
| [MUS-25](https://linear.app/music-ai-platform/issue/MUS-25/validate-component-arrangements-before-choosing-navigation) | Validate component arrangements before choosing navigation | Later | [MUS-23](https://linear.app/music-ai-platform/issue/MUS-23/add-optional-video-and-detail-docks-to-the-original-stems-workspace), [MUS-24](https://linear.app/music-ai-platform/issue/MUS-24/separate-selection-loop-viewport-and-audible-source-state) |

## [Piano transcription and note views](https://linear.app/music-ai-platform/project/piano-transcription-and-note-views-f718acc7694a)

A real recording produces versioned notes and MIDI that can be explored inside the original studio.

| Ticket | Outcome | Phase | Blocked by |
|---|---|---|---|
| [MUS-26](https://linear.app/music-ai-platform/issue/MUS-26/land-versioned-note-artifacts-and-provenance-independently-of-ui) | Land versioned note artifacts and provenance independently of UI | First | [MUS-5](https://linear.app/music-ai-platform/issue/MUS-5/split-the-current-working-tree-into-reviewable-changes) |
| [MUS-27](https://linear.app/music-ai-platform/issue/MUS-27/review-and-isolate-optional-piano-providers-and-benchmarks) | Review and isolate optional piano providers and benchmarks | First | [MUS-26](https://linear.app/music-ai-platform/issue/MUS-26/land-versioned-note-artifacts-and-provenance-independently-of-ui) |
| [MUS-28](https://linear.app/music-ai-platform/issue/MUS-28/extract-a-validated-performance-adapter-and-local-midi-import) | Extract a validated performance adapter and local MIDI import | Next | [MUS-26](https://linear.app/music-ai-platform/issue/MUS-26/land-versioned-note-artifacts-and-provenance-independently-of-ui), [MUS-11](https://linear.app/music-ai-platform/issue/MUS-11/finish-artifact-first-migration-in-the-original-studio) |
| [MUS-29](https://linear.app/music-ai-platform/issue/MUS-29/mount-note-roll-keyboard-and-staff-as-reusable-studio-details) | Mount note roll, keyboard and staff as reusable studio details | Next | [MUS-28](https://linear.app/music-ai-platform/issue/MUS-28/extract-a-validated-performance-adapter-and-local-midi-import), [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17/define-and-adapt-the-shared-transport-interface), [MUS-22](https://linear.app/music-ai-platform/issue/MUS-22/extract-original-studio-tokens-and-reference-component-specimens) |
| [MUS-30](https://linear.app/music-ai-platform/issue/MUS-30/reopen-selected-transcription-revisions-in-the-song-workspace) | Reopen selected transcription revisions in the song workspace | Next | [MUS-28](https://linear.app/music-ai-platform/issue/MUS-28/extract-a-validated-performance-adapter-and-local-midi-import), [MUS-11](https://linear.app/music-ai-platform/issue/MUS-11/finish-artifact-first-migration-in-the-original-studio) |

## [Beats, measures and smart metronome](https://linear.app/music-ai-platform/project/beats-measures-and-smart-metronome-c3b0a4d8ea1e)

Musicians can correct a beat grid, loop bars and practice with an accurately following click.

| Ticket | Outcome | Phase | Blocked by |
|---|---|---|---|
| [MUS-31](https://linear.app/music-ai-platform/issue/MUS-31/implement-beat-map-validation-and-musical-time-conversion) | Implement beat-map validation and musical time conversion | Next | [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17/define-and-adapt-the-shared-transport-interface) |
| [MUS-32](https://linear.app/music-ai-platform/issue/MUS-32/add-editable-beat-and-measure-ruler-with-revision-history) | Add editable beat and measure ruler with revision history | Next | [MUS-31](https://linear.app/music-ai-platform/issue/MUS-31/implement-beat-map-validation-and-musical-time-conversion), [MUS-24](https://linear.app/music-ai-platform/issue/MUS-24/separate-selection-loop-viewport-and-audible-source-state) |
| [MUS-33](https://linear.app/music-ai-platform/issue/MUS-33/schedule-following-metronome-and-count-in) | Schedule following metronome and count-in | Next | [MUS-31](https://linear.app/music-ai-platform/issue/MUS-31/implement-beat-map-validation-and-musical-time-conversion), [MUS-18](https://linear.app/music-ai-platform/issue/MUS-18/schedule-seamless-local-loops-and-discontinuities) |
| [MUS-34](https://linear.app/music-ai-platform/issue/MUS-34/add-beat-and-bar-snapping-for-free-loop-controls) | Add beat and bar snapping for free loop controls | Next | [MUS-32](https://linear.app/music-ai-platform/issue/MUS-32/add-editable-beat-and-measure-ruler-with-revision-history), [MUS-18](https://linear.app/music-ai-platform/issue/MUS-18/schedule-seamless-local-loops-and-discontinuities) |
| [MUS-35](https://linear.app/music-ai-platform/issue/MUS-35/compare-beat-and-downbeat-providers-on-an-annotated-corpus) | Compare beat and downbeat providers on an annotated corpus | First | — |
| [MUS-36](https://linear.app/music-ai-platform/issue/MUS-36/publish-automatic-beat-maps-through-the-job-pipeline) | Publish automatic beat maps through the job pipeline | Later | [MUS-31](https://linear.app/music-ai-platform/issue/MUS-31/implement-beat-map-validation-and-musical-time-conversion), [MUS-35](https://linear.app/music-ai-platform/issue/MUS-35/compare-beat-and-downbeat-providers-on-an-annotated-corpus), [MUS-9](https://linear.app/music-ai-platform/issue/MUS-9/centralize-job-submission-across-http-and-agent-tools), [MUS-10](https://linear.app/music-ai-platform/issue/MUS-10/claim-jobs-atomically-and-publish-one-result-per-execution) |

## [Saved phrases and groove practice](https://linear.app/music-ai-platform/project/saved-phrases-and-groove-practice-cbbccb07ccd3)

A musician can save a passage and backing mix, return to it, and reuse a recorded groove independently.

| Ticket | Outcome | Phase | Blocked by |
|---|---|---|---|
| [MUS-37](https://linear.app/music-ai-platform/issue/MUS-37/open-local-media-immediately-while-analysis-progresses) | Open local media immediately while analysis progresses | Next | [MUS-11](https://linear.app/music-ai-platform/issue/MUS-11/finish-artifact-first-migration-in-the-original-studio), [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17/define-and-adapt-the-shared-transport-interface) |
| [MUS-38](https://linear.app/music-ai-platform/issue/MUS-38/persist-saved-phrases-with-mix-and-result-revision) | Persist saved phrases with mix and result revision | Next | [MUS-24](https://linear.app/music-ai-platform/issue/MUS-24/separate-selection-loop-viewport-and-audible-source-state), [MUS-30](https://linear.app/music-ai-platform/issue/MUS-30/reopen-selected-transcription-revisions-in-the-song-workspace) |
| [MUS-39](https://linear.app/music-ai-platform/issue/MUS-39/save-and-audition-a-recorded-groove-from-aligned-stems) | Save and audition a recorded groove from aligned stems | Later | [MUS-38](https://linear.app/music-ai-platform/issue/MUS-38/persist-saved-phrases-with-mix-and-result-revision), [MUS-19](https://linear.app/music-ai-platform/issue/MUS-19/share-stem-mixing-and-explicit-source-audition), [MUS-34](https://linear.app/music-ai-platform/issue/MUS-34/add-beat-and-bar-snapping-for-free-loop-controls) |
| [MUS-40](https://linear.app/music-ai-platform/issue/MUS-40/play-saved-grooves-from-the-standalone-metronome) | Play saved grooves from the standalone metronome | Later | [MUS-39](https://linear.app/music-ai-platform/issue/MUS-39/save-and-audition-a-recorded-groove-from-aligned-stems), [MUS-33](https://linear.app/music-ai-platform/issue/MUS-33/schedule-following-metronome-and-count-in), [MUS-20](https://linear.app/music-ai-platform/issue/MUS-20/evaluate-pitch-preserving-slowdown-and-latency-compensation) |
| [MUS-41](https://linear.app/music-ai-platform/issue/MUS-41/record-and-replay-a-practice-take-against-the-source) | Record and replay a practice take against the source | Later | [MUS-18](https://linear.app/music-ai-platform/issue/MUS-18/schedule-seamless-local-loops-and-discontinuities), [MUS-19](https://linear.app/music-ai-platform/issue/MUS-19/share-stem-mixing-and-explicit-source-audition), [MUS-38](https://linear.app/music-ai-platform/issue/MUS-38/persist-saved-phrases-with-mix-and-result-revision) |

## [Video and reference playback](https://linear.app/music-ai-platform/project/video-and-reference-playback-c744361b391c)

Uploaded video follows local playback. Hosted reference playback has explicitly tested capabilities.

| Ticket | Outcome | Phase | Blocked by |
|---|---|---|---|
| [MUS-42](https://linear.app/music-ai-platform/issue/MUS-42/establish-hosted-video-capabilities-before-committing-the-import-flow) | Establish hosted-video capabilities before committing the import flow | First | — |
| [MUS-43](https://linear.app/music-ai-platform/issue/MUS-43/import-local-video-with-stable-audiovideo-alignment) | Import local video with stable audio/video alignment | Next | [MUS-37](https://linear.app/music-ai-platform/issue/MUS-37/open-local-media-immediately-while-analysis-progresses), [MUS-11](https://linear.app/music-ai-platform/issue/MUS-11/finish-artifact-first-migration-in-the-original-studio) |
| [MUS-44](https://linear.app/music-ai-platform/issue/MUS-44/synchronize-a-reusable-video-dock-with-shared-transport) | Synchronize a reusable video dock with shared transport | Later | [MUS-43](https://linear.app/music-ai-platform/issue/MUS-43/import-local-video-with-stable-audiovideo-alignment), [MUS-18](https://linear.app/music-ai-platform/issue/MUS-18/schedule-seamless-local-loops-and-discontinuities), [MUS-20](https://linear.app/music-ai-platform/issue/MUS-20/evaluate-pitch-preserving-slowdown-and-latency-compensation), [MUS-23](https://linear.app/music-ai-platform/issue/MUS-23/add-optional-video-and-detail-docks-to-the-original-stems-workspace), [MUS-42](https://linear.app/music-ai-platform/issue/MUS-42/establish-hosted-video-capabilities-before-committing-the-import-flow) |

## [Harmony and passage understanding](https://linear.app/music-ai-platform/project/harmony-and-passage-understanding-d56e5f6bc73e)

A musician can inspect and audition evidence for a musical interpretation without losing their passage.

| Ticket | Outcome | Phase | Blocked by |
|---|---|---|---|
| [MUS-45](https://linear.app/music-ai-platform/issue/MUS-45/compute-inspectable-chord-candidates-from-selected-notes) | Compute inspectable chord candidates from selected notes | Later | [MUS-29](https://linear.app/music-ai-platform/issue/MUS-29/mount-note-roll-keyboard-and-staff-as-reusable-studio-details), [MUS-31](https://linear.app/music-ai-platform/issue/MUS-31/implement-beat-map-validation-and-musical-time-conversion) |
| [MUS-46](https://linear.app/music-ai-platform/issue/MUS-46/add-evidence-linked-passage-explanations-and-replay-actions) | Add evidence-linked passage explanations and replay actions | Later | [MUS-45](https://linear.app/music-ai-platform/issue/MUS-45/compute-inspectable-chord-candidates-from-selected-notes), [MUS-38](https://linear.app/music-ai-platform/issue/MUS-38/persist-saved-phrases-with-mix-and-result-revision), [MUS-9](https://linear.app/music-ai-platform/issue/MUS-9/centralize-job-submission-across-http-and-agent-tools) |
| [MUS-47](https://linear.app/music-ai-platform/issue/MUS-47/prototype-per-voice-groove-analysis-and-timing-auditions) | Prototype per-voice groove analysis and timing auditions | Later | [MUS-36](https://linear.app/music-ai-platform/issue/MUS-36/publish-automatic-beat-maps-through-the-job-pipeline), [MUS-39](https://linear.app/music-ai-platform/issue/MUS-39/save-and-audition-a-recorded-groove-from-aligned-stems), [MUS-20](https://linear.app/music-ai-platform/issue/MUS-20/evaluate-pitch-preserving-slowdown-and-latency-compensation) |
