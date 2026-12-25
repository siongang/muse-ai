# Integrated piano beta roadmap

A pianist plays with a performance, inspects a passage in Study and returns to Practice. See the [product requirements](PRODUCT_VISION.md) for the full workflow. The first beta must demonstrate that round trip on real recordings. Use [Linear](https://linear.app/music-ai-platform/team/MUS/all) for active work, priorities and dependencies.

## What exists

| Foundation on main | Gap to close |
|---|---|
| [Song Study](tdd/song-study.md) opens MIDI and piano recordings, shows estimated chords, lit keys and a roll, and offers electric and acoustic piano playback. The studio has waveform tracks. | Bring both into one song session. Share selection, mix and loop across tools and preserve existing recording links. |
| The [audio engine](tdd/audio-engine.md) provides local scheduling, mixing, loops and click support. | Validate track controls, pitch-preserving slowdown, count-in and stable timing together on real passages. |
| Transkun handles solo piano. The four-stem Demucs provider returns drums, bass, vocals and other. | Evaluate a separate piano output and the remaining band for bleed, missing accompaniment and drift before promising piano removal. |
| Beat-map contracts and candidate bar estimates exist. | Verify downbeats on expressive performances, allow corrections and fall back to source time in gaps. |
| Jobs and artifacts retain source and result identities. [Portable deployment](PORTABLE_DEPLOYMENT.md) covers packaging and recovery. | Restore a saved exercise across revisions and validate the entire workflow on the private host. |

## Current execution order and worktree ownership

Start with the timeline and shared song session while evaluating beat recovery and piano isolation in parallel. Integrate Practice and Study one working passage at a time. Use fixtures to verify timing and state while visual decisions and model evaluations proceed.

The [audio engine TDD](tdd/audio-engine.md) owns engine architecture, implementation sequence and verification. Linear owns the remaining ticket scope and dependencies. Design reviews follow [DESIGN.md](DESIGN.md).

Worktree ownership from the original workspace split. Check the current branches with `git worktree list` before starting. Paths are relative to the parent of the original repository unless marked otherwise.

| Checkout | Branch / purpose | Ownership |
|---|---|---|
| musicai | codex/design-workbench | Active design fixtures, opt-in CSS, visual reference copies and historical specimen evidence. Local WIP commit; no design approval or production PR implied. |
| musicai-worktrees/audio-engine | codex/mus-59-soundfont-evaluation | Engine code, its tests, render evidence and engine-specific development dependencies. |
| ~/.codex/worktrees/song-study/musicai | codex/mus-61-song-study | Local review of MIDI and recording import, harmony and the synchronized keyboard and roll, using the shared engine on main. |
| musicai-worktrees/foundation | codex/foundation-main-integration | Reviewed checks/toolchain/CI integration. |
| musicai-worktrees/plan | codex/mus-5-workspace-plan | Shared plan, contracts, research and change-split records. |
| musicai-worktrees/archive-mixed-2026-12-06 | codex/archive-mixed-2026-12-06 | Local-only recovery snapshot of every previously tracked and untracked nonignored file. Includes held provider/client/prototype experiments. Do not push this mixed snapshot as a feature. |

The recovery commit is 82800c35523b99ec45ddc3a9df82e3e66113b40d. All 303 extant files were SHA-256 verified against the original checkout before cleanup. Ignored local data, environments and secrets are not in that commit and remain in the original folder. The file-hash inventory is retained locally under musicai-worktrees/review-state/workspace-snapshot.json. Older temporary archives are supplemental, not the only recovery path.

Keep the original design checkout and recovery snapshot intact. Use the dedicated audio-engine worktree for engine changes. Use an isolated branch based on current main for planning changes. Check actual files and tests on main before reusing archived work. Publish only the reviewed component or capability and its dependencies.

## Product milestones

These are overlapping workstreams. Start with a short loop, a known mix and a specific note revision. Complete the same trip with real media before beta sign-off.

| Phase | Demonstration and acceptance | Linear starting points |
|---|---|---|
| 1. Frontend foundations | Open a song in Practice. Resize a tool above the timeline, switch to Study and return without restarting playback or changing what is audible. Review waveform rows first. | [MUS-22](https://linear.app/music-ai-platform/issue/MUS-22)–25, [MUS-48](https://linear.app/music-ai-platform/issue/MUS-48)–54, [MUS-102](https://linear.app/music-ai-platform/issue/MUS-102) |
| 2. Rhythm and processing | Play the original during analysis. Correct a changing-tempo passage, snap a loop and enter on count-in. Check a failed analysis and a free-time passage. Benchmark isolation separately. | [MUS-32](https://linear.app/music-ai-platform/issue/MUS-32), MUS-34–37, MUS-84, MUS-107–108 |
| 3. Practice | Mix stems, slow playback, follow chords and video, and save a loop. Test comping and reharmonization with the available parts. Restore the original mix in one action. | [MUS-19](https://linear.app/music-ai-platform/issue/MUS-19)–20, MUS-38, MUS-42–44, MUS-105–106, MUS-109–114 |
| 4. Study | Inspect the loop, hear a voicing, correct notes and chord changes, and return to the same backing mix. Test both missing analysis and a newer revision. | [MUS-29](https://linear.app/music-ai-platform/issue/MUS-29), MUS-45–46, MUS-115–116, MUS-118–120 |
| 5. Integrated private beta | Reopen the saved exercise from Home or Library. Verify isolation between projects, recovery after worker loss, private access, redeploy and matched media/database restore. | MUS-12, MUS-85, [MUS-90](https://linear.app/music-ai-platform/issue/MUS-90), MUS-102–103 |
| 6. Deeper practice | Save a musical idea and replay it in context. Explore collections, recording and comparison, voice leading, harmonic function, AI demonstrations and score export. | MUS-41, MUS-104, MUS-117, MUS-121–123, [MUS-124](https://linear.app/music-ai-platform/issue/MUS-124)–125 |

## Beta acceptance

**Required.** Verify Home and Library, progressive import, shared Practice and Study, multitrack mixing, supported instrument separation, piano transcription, musical loops, tempo controls, chord timeline and live cues, roll and keyboard, basic corrections, synchronized video for supported media, and saved songs and passages. Include a solo piano recording and a live band or gospel performance. Recheck the passage after reload.

**Targets.** [Scrolling grand staff](https://linear.app/music-ai-platform/issue/MUS-116) and [contextual AI chat](https://linear.app/music-ai-platform/issue/MUS-46) can ship independently when their readability and evidence checks pass. Either can be absent at beta sign-off. Keep the roll and chord inspection available.

**Conditional features.** [Piano isolation](https://linear.app/music-ai-platform/issue/MUS-107) must prove usable accompaniment before offering Replace pianist. Keep manual stem mixing available. Validate hosted video separately from audio retrieval. Track the full sectioned chart in MUS-113 alongside the two required chord displays.

**Independent research.** Evaluate microphone transcription against direct MIDI input in [MUS-126](https://linear.app/music-ai-platform/issue/MUS-126) and physical iPad usability in [MUS-127](https://linear.app/music-ai-platform/issue/MUS-127). Neither blocks the desktop and laptop beta.

## Delivery rules

Review one component family at a time using [DESIGN.md](DESIGN.md). Keep source identity and transport in the [shared contracts](COMPONENTS.md). Server jobs publish artifacts and only providers import model libraries. Follow [development checks](DEV_PROCESS.md) and verify real-model quality separately from fixture results.

Private deployment requires feature review, host approval and recovery evidence under [MUS-90](https://linear.app/music-ai-platform/issue/MUS-90). Public uploads additionally require ownership, resource bounds and retention under MUS-13–15. The [initial backlog](planning/README.md) records history. Linear owns current execution.
