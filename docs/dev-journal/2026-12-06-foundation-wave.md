# First parallel foundation implementation

The user authorized parallel ticket implementation on 6 December 2026. Three sub-agents owned the change inventory, frontend checks and studio design. Root orchestrated dependencies, preserved the baseline, reviewed their work, added CI, and completed artifact validation after the backend agent stopped. No existing work was reset or discarded. These are unmerged candidate implementations on the existing working branch, not a released foundation or completed project backlog.

## Ticket boundaries and outcomes

| Ticket | Ownership and concrete result | Remaining acceptance/release gate |
|---|---|---|
| MUS-5 | Inventory agent mapped all 89 baseline paths with original hashes and explicit ownership for mixed files. Four isolated backend slices passed their relevant suites. See [split record](../planning/current-change-split.md). | Actual ticket branches/PRs, frontend isolated split verification and merge remain. Temporary patches preserve candidates; they are not published PRs. |
| MUS-6 | Frontend agent added pinned tsx, reproducible check scripts, typed API returns and semantic lifecycle fixes without lint suppression. Late initialization and superseded engine callbacks are tested. Project changes reset local loading state; the original workspace remounts by project identity. First Play no longer skips loading due to a stale initialization closure. | Unit tests do not establish browser playback timing. Existing legacy adapter/type demonstration files retain limited assertions and run as grouped checks. |
| MUS-22 | Design agent extracted opt-in black/zinc/cyan tokens and presentational buttons, toggles and numeric fields. An isolated `/design-specimens` route retains 200 px headers, 64 px rows and a 32 px ruler. See visual evidence (held local path `../design-evidence/README.md`). | Final composition remains open. The actual studio is not replaced or restyled. Existing pan knob keyboard/touch limitations and playback/dock acceptance remain separate. |
| MUS-7 | Root added separate frontend and backend GitHub Actions jobs, a PR template, pinned fast-test dependencies and a static provider-import guard. Frontend agent independently reviewed these files. | Hosted workflow execution and required branch checks must be verified on a real PR. Local checks do not configure GitHub branch protection. |
| MUS-26 | Backend agent and root added finite timeline/count validation, publication-boundary revalidation, same-project/output-directory checks and readable MIDI parsing with mido. Integration tests cover empty results, malformed output rejection, provenance, pedal semantics and immutable prior results on distinct reruns. | Atomic concurrent publication/retry fencing remains MUS-10. These checks do not measure transcription accuracy. |

The inventory gate allowed independent tooling work to start while MUS-5's branch/PR work remains open. MUS-7 was prepared alongside MUS-6 and then verified against its actual scripts. Agents did not impersonate Linear users; session delegation names identify implementation ownership, while Linear assignment fields remain unchanged.

## Verification evidence

- Fresh `npm ci` followed by `npm run check`: lint has zero errors/warnings, typecheck passes, 15 Node tests pass. Seven fetch-boundary tests, three engine lifecycle tests and two pedal tests execute alongside the three grouped legacy files.
- Root repeated the frontend checks and production build under Node 22.23.5. Both passed, including the specimen route.
- Frontend package-lock inspection found no changes to any pre-existing package entry content or version relative to the preserved baseline. Only tsx and its 29 new runner/platform entries were added. Existing Next 16.5/MIDI changes remain separate pre-existing review concerns.
- A fresh Python 3.11 environment installed `backend/requirements-test.txt` and passed 52 tests. No model packages or checkpoints are in that environment. One third-party Starlette/AnyIO deprecation warning remains. Linux x86-64 wheels for the pinned dependencies were resolved/downloaded separately; this is not a hosted Linux execution claim.
- The provider import guard passes on the application. Six tests exercise forbidden ordinary/nested/literal dynamic imports, valid providers/comments and missing application roots. This static guard does not prevent arbitrary runtime import obfuscation.
- Browser measurements (held local path `../design-evidence/checks.json`) cover desktop/narrow dimensions, header alignment after scrolling, toggle/numeric/disabled/error behavior and all five reference images. Original full-studio screenshots use a clean committed-source archive with intercepted authored API responses and shared installed dependencies. They do not use a real uploaded song.
- [Real-model evidence](../evidence/mus-26-real-model-smoke.json) records a real Basic Pitch 0.4.0 run through upload, FFmpeg conversion, job dispatch and artifact download. Only broker enqueue was replaced with direct task execution. Both MIDI and JSON were parsed back and checked for parent/producing-job lineage. The original authored two-second tone phrase is a smoke fixture, not an acoustic-piano accuracy benchmark.

The initial real-model smoke exposed installed setuptools 84.2.1 despite the existing runtime requirement `setuptools<82`; resampy could not import pkg_resources. Installing the declared compatible setuptools 81.0.0 repaired that local virtual environment, and the smoke passed. No new dependency workaround was added to application code. mido 1.3.3 is now an explicit format-parser dependency in the piano runtime and fast-test lock; it is not an ML library.

## Reproduction

From frontend, run `npm ci`, `npm run check` and `npm run build` using Node 22. From the repository root, install the fast-test lock in a fresh Python 3.11 environment, then run `python -m pytest -q` and `python scripts/check_provider_imports.py`. The CI workflow uses the same commands.

For a separate actual-model smoke, install the piano runtime including FFmpeg, then run:

```sh
PYTHONPATH=backend backend/venv/bin/python backend/scripts/dev/smoke_note_artifacts.py --output /tmp/musicai-note-smoke.json
```

The script uses isolated temporary SQLite/media storage and original authored tones. It does not need a live broker, production project or external recording. Run model smoke checks separately from the fast suite.

## Scope preserved

No shared transport, beat detection, video synchronization, groove extraction or new Study behavior is claimed by this wave. No public deployment, PostgreSQL migration validation, broker failure recovery or browser audio timing benchmark was performed. Generated frontend/AGENTS.md belongs to the pre-existing framework tooling review. Original source/reference PNG hashes are preserved. Review and merge these bounded changes before using them as the next implementation baseline.

Incremental review exports are in `/tmp/musicai-wave-1-patches/index.json`, separated by the five tickets, orchestration documentation and generated framework guidance. Every group passed clean apply checks and file-byte comparison in a separate replay worktree. These patches use the preserved uncommitted snapshot as their base; they are not patches against bare HEAD or substitutes for reviewed PRs. The synthetic snapshot commit exists only in that temporary review repository; no commit was made in the shared application repository.

## Subsequent non-design PR publication

Reconciliation after publication: GitHub reports #9–#12 merged, but #10–#12 targeted their predecessor feature branches. Only #9 reached main. [PR #13](https://github.com/siongang/music-ai-assistant/pull/13) now promotes the combined reviewed result to main; [PLAN.md](../PLAN.md#current-execution-order-and-worktree-ownership) records the engine/design split. The publication account below describes the earlier draft-stack state and must not be read as current merge status.

After the user authorized non-design PRs, validated changes were reconstructed on clean worktrees from current origin/main rather than committing the mixed working tree. The following draft PR stack is published:

- [#9](https://github.com/siongang/music-ai-assistant/pull/9): validated versioned note artifacts and Basic Pitch correctness, MUS-26.
- [#10](https://github.com/siongang/music-ai-assistant/pull/10): frontend checks and lifecycle fixes, MUS-6.
- [#11](https://github.com/siongang/music-ai-assistant/pull/11): Next/toolchain and compatible dependency fixes, MUS-55; npm audit falls from 17 findings to zero.
- [#12](https://github.com/siongang/music-ai-assistant/pull/12): CI and provider-import guard, MUS-7.

Each diff contains one review concern; review/merge order is #9, #10, #11, #12. No merge occurred. Both jobs passed in the [hosted Checks run](https://github.com/siongang/music-ai-assistant/actions/runs/47733929505). Required branch protection was not changed.

The isolated backend PR passes 45 tests; the final stack passes 51 with the six import-guard tests. Frontend PRs execute 13 tests. Earlier 52/15 counts describe the mixed working tree: its queue-failure test and separate piano/pedal adapter tests are intentionally outside these PRs. An actual Basic Pitch/FFmpeg smoke was repeated successfully against the isolated backend branch. Counts are scope-specific, not claims that all mixed-tree work was published.

Design code, screenshots, reference assets and design documentation remain local. Optional-provider experiments, unfinished submission/concurrency/client migration and broad comment cleanup are also held for their own tickets. The original shared working branch and files remain preserved. Clean PR worktrees are under `/Users/siongang/Code/musicai-worktrees`; publication evidence and the model-smoke report are in its `review-state` directory.
