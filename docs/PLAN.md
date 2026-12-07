# Build plan

Direction updated 6 December 2026: build reusable pieces and preserve functioning studio behavior while iterating the complete visual language component by component. The user rejected both the current specimen treatment and piano shell. Follow [the design review sequence](DESIGN.md), refine concrete comparisons with user feedback, and assemble reviewed components incrementally instead of redesigning the whole platform each round.

## What exists

Next.js studio has project navigation, track controls, waveforms and a Web Audio engine. FastAPI, Celery, registries and database artifacts support separation/transcription. The uncommitted piano work adds versioned notes, optional providers, import and a separate player. It also mixes functional changes with comment removal and a framework upgrade. See [the change review](CHANGE_REVIEW.md) before starting implementation. Existing code counts as a candidate to reuse until its acceptance checks pass.

## Current execution order and worktree ownership

Workspace separation established 6 December 2026. This section owns implementation order; Linear owns live status. Design reviews can proceed alongside engine work. A component's appearance does not need to be accepted before its timing/state contracts can be tested.

| Order | Outcome | Review boundary |
|---|---|---|
| 1 | Bring the reviewed frontend checks, toolchain and CI onto main | [PR #13](https://github.com/siongang/music-ai-assistant/pull/13). PR #9 reached main; #10–#12 merged into feature branches, so their combined result still needs this final integration. |
| 2 | Establish correct rate-1 audio clock, scheduling and mix continuity | [PR #14](https://github.com/siongang/music-ai-assistant/pull/14), MUS-57. Authored unit and offline audio renders; no UI redesign or shared-MIDI claim. |
| 3 | Make initialization, loading, pending play and disposal safe | MUS-58. Deferred resume/fetch/decode fixtures and explicit interruption/recovery behavior. |
| 4 | Characterize both players, then consolidate transport and concurrent sources | MUS-16 and MUS-17, with MUS-19 mixing. Audio, aligned stems, MIDI and click must use one clock and mixer; retain parity fixtures before removing the second transport. |
| 5 | Add a replaceable MIDI instrument and complete musical loop/click behavior | MUS-59 instrument evaluation; MUS-18 loop discontinuities and MUS-33 following click. Instrument research can start earlier; production integration follows the shared transport. MUS-28 owns extracting the held performance adapter. |
| 6 | Evaluate pitch-preserving speed and harden long-session playback | MUS-20 and MUS-21. Measure processing delay, relative alignment, memory and supported device/browser behavior. |
| Parallel | Iterate visual component families | MUS-22 and MUS-48–54; follow DESIGN.md. Accepted controls and views integrate through the shared transport interface, one small component PR at a time. |
| Parallel discovery | Establish device/backend limits and platform feasibility | MUS-60. Browser capabilities first; native drivers/VST hosting need measured requirements and their own backend implementation. |

The engine implementation lives under frontend/src/features/audio-engine/core because it currently runs on the user's device. It stays independent of React layout, network schemas and ML providers. UI controls send commands; views consume transport state. During the split, both the design checkout and documentation branch include the engine parent commit for a runnable base, but new engine edits belong only in the audio-engine worktree.

Local workspace layout (paths are relative to the parent of the original repository):

| Checkout | Branch / purpose | Ownership |
|---|---|---|
| musicai | codex/design-workbench | Active design fixtures, opt-in CSS, visual reference copies and historical specimen evidence. Local WIP commit; no design approval or production PR implied. |
| musicai-worktrees/audio-engine | codex/mus-57-clock-foundation | Engine code, its tests, render evidence and engine-specific development dependencies. |
| musicai-worktrees/foundation | codex/foundation-main-integration | Reviewed checks/toolchain/CI integration. |
| musicai-worktrees/plan | codex/mus-5-workspace-plan | Shared plan, contracts, research and change-split records. |
| musicai-worktrees/archive-mixed-2026-12-06 | codex/archive-mixed-2026-12-06 | Local-only recovery snapshot of every previously tracked and untracked nonignored file. Includes held provider/client/prototype experiments. Do not push this mixed snapshot as a feature. |

The recovery commit is 82800c35523b99ec45ddc3a9df82e3e66113b40d. All 303 extant files were SHA-256 verified against the original checkout before cleanup. Ignored local data, environments and secrets are not in that commit and remain in the original folder. The file-hash inventory is retained locally under musicai-worktrees/review-state/workspace-snapshot.json. Older temporary archives are supplemental, not the only recovery path.

Review #13 first, then #14, then the documentation PR based on #14. After each merge, retarget/rebase remaining PRs onto updated main and rerun their checks. Do not merge a stacked PR only into its predecessor's feature branch and assume main received it. Do not merge or push design WIP without an accepted component outcome.

Held work is inventoried in the preserved change manifest and local recovery checkout: optional providers/model environments (MUS-27), incomplete HTTP/agent submission and job fencing (MUS-9/10), partial original-studio artifact migration/proxy work (MUS-11), performance adapter/prototype routes (MUS-28/29), and unrelated comment cleanup. These need their own coherent implementation and acceptance evidence before publication. Existing model benchmark evidence is retained as research, not registration of those providers on the published base.

Before another engine task, use its dedicated worktree. Before a design task, use the original design checkout. Never switch the shared dirty checkout to create a supposed isolated branch. Shared package/lockfile edits belong to the ticket adding the dependency; generate its lockfile from that ticket's manifest. Reconcile WIP with main by owned files/hunks, not by copying a whole old checkout over current main.

## Product milestones

| Milestone | Demonstration | Gate |
|---|---|---|
| A. Reviewable foundation | One reproducible install and check command, documented split of current work | Green meaningful checks and migration tests |
| B. Shared playback | Same source, stems and MIDI fixture share seek, pause, loop and disposal | Actual audio timing evidence under load |
| C. Independent components | Existing studio hosts reviewed track/note components using shared state | No clock restart or lost loop when panels change |
| D. Musical practice | Correct a beat map, loop two changing-tempo bars and enter after count-in | Validated grid and following click |
| E. Return to practice | Save phrase/mix, reopen it and reuse a recorded groove | Durable identities, revision behavior and seam checks |
| F. Watch and understand | Local video and note/chord evidence follow the same passage | Measured local sync and scoped evidence |
| G. Private staging | Real uploaded recording and saved result survive redeploy/restore | Restricted access, durable media, recoverable jobs |
| H. Public release | Multiple users upload and practice independently | Ownership, quotas, retention and operations checks |

A manually marked beat map lets rhythm UI advance before a provider is chosen. Local fixtures let views advance before inference is available. Run the beat-tracker and hosted-video feasibility experiments early. Do not make each project wait for every earlier project to finish. Ticket blockers record actual dependencies.

## Delivery rules

Each ticket owns one behavior with source paths, scope, explicit checks and evidence. Plan target layers before implementation. Keep the existing provider-only model import boundary. Model experiments, framework upgrades, unrelated cleanup and product integration should be separately reviewable. Small PRs are judged by coherent behavior and review effort, not an arbitrary line limit.

Local playback owns gestures and scheduling. Server jobs produce durable artifacts. No panel fetches or starts a model directly. Performance targets in the research are initial test targets, and are not measurements or an SLA. Choose a supported machine/browser baseline in the playback characterization ticket.

## Open product choices

Panels may be docked above, below or beside the original tracks. Study and Practice may become presets if tests support them. Neither choice blocks transport, beat maps, MIDI views, video, phrase persistence or a following click. Components should render meaningfully in a simple fixture harness before final navigation is selected.

## Later discovery

Full scores need rhythmic quantization, meter and engraving with separate quality checks. Wider part transcription needs separation/transcription evaluation by instrument. Key/section analysis needs its own persisted evidence and uncertainty contract. Live input and recording require latency and permission work. A first practice-take ticket is scoped in the backlog. Automatic symbolic groove transfer, generating accompaniment and desktop packaging remain discovery work after the current component milestones.

## Linear

See [the project and ticket index](planning/README.md). The local JSON retains the initial detailed ticket content and remote identifiers. Subsequent scheduling belongs in Linear. The initial snapshot predates the revised component design tickets MUS-48 through MUS-54. See the design index for the current review sequence; Linear owns readiness. Model/platform spikes are prioritized for early discovery but remain Backlog. Dates and estimates are intentionally unset until baseline work is measured.
