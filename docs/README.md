# Documentation

Muse helps pianists study a passage and play it with the band. Practice and Study share the same song. The roadmap distinguishes the current implementation from the integrated beta.

## Start here

| Document | Owns |
|---|---|
| [Product direction](PRODUCT_VISION.md) | Audience, product requirements and learning workflow |
| [Song study](research/song-study/README.md) | OrbKord and Ableton references, keyboard comparisons and listening tasks for the piano MVP |
| [Build plan](PLAN.md) | Outcomes, sequence, release gates and Linear projects |
| [Architecture](ARCHITECTURE.md) | Runtime boundaries and current versus target implementation |
| [Component contracts](COMPONENTS.md) | Timing, playback, visible panels and persistent identity |
| [Design language](DESIGN.md) | Component review sequence, reference images, design decisions and UI acceptance |
| [Technical design documents](tdd/README.md) | Implementation decisions, acceptance evidence and linked tickets |
| [Development process](DEV_PROCESS.md) | Tickets, branches, review, checks and definition of done |
| [API guide](API.md) | Upload/job/artifact flow and remaining client migration |
| [Private staging](PRIVATE_STAGING.md) | Loopback gateway, launch, preflight and recovery |
| [Portable deployment](PORTABLE_DEPLOYMENT.md) | Container release, Compose, storage and operator handoff |
| [Capabilities](CAPABILITIES.md) | Implemented operations, providers and output semantics |
| [Tech Debt in Linear](https://linear.app/music-ai-platform/view/786b00f7-5fb7-4cf6-97c2-f7e86438309c) | Implementation risks, evidence and resolution criteria |
| [Current change review](CHANGE_REVIEW.md) | Disposition of the pre-existing working tree and baseline checks; [preserved split](planning/current-change-split.md) |

## Evidence and history

[Model benchmark](PIANO_BENCHMARK.md) retains actual recorded results. [Competitor research](research/practice-study/README.md) retains the seven supplied images and researched technical options. Research suggestions are subordinate to the current plan and design decisions. [Decision journal](dev-journal/) records history and is not a second current specification. The [first foundation wave](dev-journal/2026-12-06-foundation-wave.md) records implementation boundaries, checks and remaining gates.

[Backend setup](../backend/README.md) and [frontend setup](../frontend/README.md) own commands for their applications. [Audio engine notes](../frontend/src/features/audio-engine/core/README.md) explain the existing engine and may describe legacy behavior. Read code and the current contracts before treating a proposed behavior as implemented.

Linear owns execution state, assignment, priority and dependencies. [The initial backlog snapshot](planning/backlog.json) provides local descriptions and synchronization IDs, not a second status tracker. Start with [current execution order and worktree ownership](PLAN.md#current-execution-order-and-worktree-ownership) when choosing where to work. The older split records describe the captured baseline; the current worktree split and PR sequence supersede their prospective branch instructions.
