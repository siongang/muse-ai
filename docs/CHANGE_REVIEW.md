# Current working-tree review

Scope after workspace separation: descriptions of the mixed working tree and piano/optional-provider prototype below are historical evidence from the preserved local recovery checkout. They do not establish those changes on main or in the isolated engine PR. See [current execution order and worktree ownership](PLAN.md#current-execution-order-and-worktree-ownership); source code and Linear remain authoritative for current availability.

Reviewed 6 December 2026 against committed HEAD 8ac4c01. This is a review and disposition plan. Application files were not reset, restyled or patched in the documentation/ticket task. Untracked providers, piano code and benchmark work are included. [The path inventory](planning/change-manifest.json) records a disposition for each pre-existing path. New documentation from this task is listed separately in git.

## Findings

| Priority | Evidence | Consequence | Ticket |
|---|---|---|---|
| P1 | Audio adapter listProjectAudio still uses /projects/{id}/audio; upload aliases artifact_id to audio_id; getProjectAudio casts an artifact into the former shape | Original studio migration is incomplete even though some waveform/download routes moved | [MUS-11](https://linear.app/music-ai-platform/issue/MUS-11/finish-artifact-first-migration-in-the-original-studio) |
| P1 | Dispatcher reads job, checks succeeded, then separately marks running; all attempts use the same job output directory | Two workers can run and overwrite/publish duplicate results. Catch-all dispatcher handling also returns failures instead of allowing configured transient retries to run | [MUS-10](https://linear.app/music-ai-platform/issue/MUS-10/claim-jobs-atomically-and-publish-one-result-per-execution) |
| P1 | HTTP submission imports ProviderRegistry, pins a provider and catches enqueue errors; ConvertToMidiTool creates/enqueues separately | Layer policy and job behavior diverge by caller. Changed defaults can still affect agent-created queued jobs | [MUS-9](https://linear.app/music-ai-platform/issue/MUS-9/centralize-job-submission-across-http-and-agent-tools) |
| P1 before staging | First Alembic revision creates artifacts with references to pre-existing core tables; main.py calls create_all | A fresh deployment is not provisioned solely through supported migrations | [MUS-8](https://linear.app/music-ai-platform/issue/MUS-8/bootstrap-and-upgrade-the-database-through-migrations) |
| P2 | PianoPlayer owns a separate transport and defaults uploaded sources to synthesized MIDI; recording loop wraps in animation frames | Integrating it directly would introduce a second clock and change expected listening behavior. UI stalls can delay local loop edges | [MUS-16](https://linear.app/music-ai-platform/issue/MUS-16/characterize-the-existing-studio-and-piano-players), [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17/define-and-adapt-the-shared-transport-interface), [MUS-18](https://linear.app/music-ai-platform/issue/MUS-18/schedule-seamless-local-loops-and-discontinuities), [MUS-19](https://linear.app/music-ai-platform/issue/MUS-19/share-stem-mixing-and-explicit-source-audition) |
| P2 | New workspace uses large title, card panels, hard-coded green/teal surfaces and separate Study behavior | This design is rejected by the user. Extract useful internals into original-style components | [MUS-22](https://linear.app/music-ai-platform/issue/MUS-22/extract-original-studio-tokens-and-reference-component-specimens), [MUS-23](https://linear.app/music-ai-platform/issue/MUS-23/add-optional-video-and-detail-docks-to-the-original-stems-workspace), [MUS-29](https://linear.app/music-ai-platform/issue/MUS-29/mount-note-roll-keyboard-and-staff-as-reusable-studio-details) |
| P2 | Next and eslint-config-next move from 16.1.4 to 16.5.0 with extensive lockfile churn | A framework upgrade is a separate review and compatibility question from MIDI functionality | [MUS-5](https://linear.app/music-ai-platform/issue/MUS-5/split-the-current-working-tree-into-reviewable-changes), [MUS-6](https://linear.app/music-ai-platform/issue/MUS-6/fix-frontend-lint-and-provide-one-reproducible-check-command) |
| P2 | Optional providers reject nondefault thresholds only when run; availability is mostly environment/package inspection | Unsupported options can be accepted and queued before failing. Test discovery, readiness and checkpoint behavior | [MUS-9](https://linear.app/music-ai-platform/issue/MUS-9/centralize-job-submission-across-http-and-agent-tools), [MUS-27](https://linear.app/music-ai-platform/issue/MUS-27/review-and-isolate-optional-piano-providers-and-benchmarks) |

## Reuse and separate

**Keep as feature work.** The validated JSON note contract, empty-note result, lineage, actual Basic Pitch metadata, explicit pedal semantics, optional piano adapters, measurement script and separate requirements are related to the product. The two-clip benchmark is preliminary. Keep its raw results and broaden its evidence before adopting a public default.

**Extract and restyle.** performance.ts, useful transport lifecycle handling, Canvas roll, keys and staff can serve the shared component contracts. api.ts provides useful result decoding and retry flow. Its hardcoded model-name UI, create-project-per-import behavior and separate route should remain behind adapters until song identity is settled. The current Study toggle mainly changes zoom and layout. It does not implement harmonic analysis.

**Review separately.** The Next upgrade, API proxy normalization and legacy client migration are different concerns. The marketing-page link change is tied to the prototype route and should follow the integrated feature destination. Proxy normalization is relevant infrastructure, but requires tests with API bases both including and excluding /api.

**Remove from functional PR scope.** Fifteen changed Python files have the same parsed AST as HEAD after removing docstrings. They contain comment/docstring or formatting churn rather than new behavior. This includes the DB models, job service, task wrapper, storage classes, filename utilities, conversion service and converter. Some comments in HEAD were stale, so do not blindly restore everything. Keep corrected architectural rationale, remove inaccurate examples deliberately and separate broad cleanup. The artifact service also drops an unused import alongside documentation removal.

## Proposed PR boundaries

1. Current baseline, issue mapping and CI preparation. Preserve all work before moving hunks.
2. Backend note schema and handler output, Basic Pitch correctness, relevant integration tests.
3. Optional model environments, adapters and benchmark evidence.
4. Artifact-first original studio adapter and API proxy configuration, with separate request/response checks.
5. Shared playback contract and parity fixtures, followed by loop scheduling and mixing tickets.
6. Restyled reusable note views inside original studio, followed by optional docks.
7. Any justified framework upgrade as its own compatibility PR.

Dependencies can require further splits. Do not merge all seven as a replacement giant PR. [MUS-5](https://linear.app/music-ai-platform/issue/MUS-5/split-the-current-working-tree-into-reviewable-changes) owns creating actual isolated branches from the preserved tree.

## Subsequent implementation

The [first parallel foundation journal](dev-journal/2026-12-06-foundation-wave.md) records later candidate implementations and their verification. The findings and baseline checks below are the earlier audit, not the latest test result.

## Checks performed

- backend/venv/bin/python -m pytest -q passed with 11 tests in 2.29 seconds.
- Frontend npx tsc --noEmit --incremental false passed.
- Frontend npm run lint failed with 10 errors and 27 warnings. Errors include API empty-object typing, any/ref handling in useAudioEngine and effect-state findings in upload/project hooks. Findings were measured in the current tree. Their presence before the ESLint/framework change was not established.
- Existing frontend unit files have no package test script. They were not run in this review. [MUS-6](https://linear.app/music-ai-platform/issue/MUS-6/fix-frontend-lint-and-provide-one-reproducible-check-command) establishes a supported command and meaningful assertions.
- No full production build, fresh PostgreSQL provisioning, Redis-outage test, duplicate-worker test, browser playback benchmark or new real-model inference was run in this planning task. Existing benchmark results are retained as prior evidence.

## Documentation cleanup

Consolidated the former SCHEMAS.md, WORKFLOWS.md and FRONTEND_API_MIGRATION.md into API.md. Folded TOOLS.md into AGENT.md and API.md. Replaced the older piano-only execution plan with PLAN.md, component contracts and the Linear backlog. Updated references including historical links without discarding journal content. Kept the five originals, benchmark, setup docs and journals. Shortened the stale upload-feature README to current behavior and recorded its remaining adapter/picker gaps. Historical research layout recommendations are explicitly superseded by the component-first plan. The changelog is Git plus this note rather than a new parallel archive of duplicate current docs.
