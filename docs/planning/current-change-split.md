# Preserved working-tree split

Subsequent workspace separation: [PLAN.md](../PLAN.md#current-execution-order-and-worktree-ownership) owns the current checkout layout and implementation order. The full mixed tree is preserved in a verified local Git recovery snapshot. [PR #13](https://github.com/siongang/music-ai-assistant/pull/13) promotes the reviewed foundation to main, [PR #14](https://github.com/siongang/music-ai-assistant/pull/14) isolates engine timing, and documentation is separate. Design remains a local WIP branch. The inventory and feasibility notes below are historical; they are not the current PR status.

MUS-5 execution record, 6 December 2026. The manifest now covers **all 89 paths** present before parallel implementation: 84 extant files and five deletions, tracked and untracked, including planning docs and original reference PNGs. The prior manifest covered only 52 application/setup paths. It also assigned the provider registry and configured MIDI default to the client ticket; both now correctly belong to the optional-provider review.

This inventory unblocks independent ticket work. It does not claim that the current mixed tree, any resulting PR, or every ticket acceptance check is complete. No existing files were reset, stashed, committed or moved into branches by this task. The rejected piano shell is preserved as extraction material.

## Baseline and recovery evidence

The immutable capture is in `/tmp/musicai-orchestration-baseline/` and records base commit `8ac4c01770ec2bc38a03870aca15252f1d279b38`:

- `status.json`: every pre-existing changed path, Git status and SHA-256 of extant content.
- `tracked.patch`: full binary-capable tracked diff.
- `working-files.tar.gz`: exact 84 extant changed files, including untracked references and source.

All 84 archive contents were matched against their recorded hashes. The five deleted pages are recorded in status and the tracked patch. The version 2 [manifest](change-manifest.json) retains those original hashes, including its own original version 1 hash. New agent edits are not silently substituted for captured content. Temporary captures are recovery aids for this local execution, not durable repository backups; preserve them until all intended changes are committed.

Each manifest entry has a primary ticket, one or more PR groups and explicit hunk ownership for mixed files. `comment_only_ast` means comparison with HEAD after removing Python docstrings; it is not a claim that every removed comment was correct. Fifteen Python files met that comparison. The artifact service additionally removes an unused import.

## Reviewable sequence

These are proposed branch names and review boundaries, not branches or PRs already created. Each branch must start from its stated base and pass its relevant checks before opening a PR. Preserve the old mixed tree and copy only owned changes. Avoid creating arbitrary nonfunctional fragments to reduce line counts.

| Group and proposed branch | One outcome and bounded changes | Base and validation |
|---|---|---|
| DOC — `codex/mus-5-change-inventory` | Architecture/design/process plan, Linear index, research originals and consolidated docs. Backend install instructions and prototype-navigation recommendations have separate hunk owners. | HEAD; verify local relative links, manifest coverage and `git diff --check`. Documentation cannot establish runtime behavior. |
| NOTES — `codex/mus-26-note-artifacts` | Schema v1 notes/pedal semantics, JSON publication including zero notes, Basic Pitch units/version/provenance and focused tests. Five files in the isolated candidate. | HEAD; backend fast suite plus invalid/empty provider output, readable MIDI and rerun-retention tests required by MUS-26. Real-model smoke remains separate. |
| MODELS — `codex/mus-27-optional-piano-providers` | Optional Transkun/ByteDance adapters, helper, registration/default selection, split requirements, benchmark evidence and matching setup instructions. `.gitignore` requirement-file exception belongs here. | NOTES; fast suite, clean separate environments, discovery/unsupported-option/checkpoint checks and authored real-model benchmark. Do not install optional models in the fast suite. |
| SUBMIT — `codex/mus-9-shared-job-submission` | HTTP precursor pins the chosen provider, rejects wrong input type and marks enqueue failure. Finish shared service behavior for HTTP and agent callers before claiming the ticket. | HEAD is a viable implementation base; the exercised slice used NOTES+MODELS. Validate both callers, queue failure and unavailable/unsupported provider options. Keep tests independent of optional models. |
| CLAIM — `codex/mus-10-job-claim-publication` | Existing succeeded-job guard and sequential-redelivery assertion are useful precursors. Finish atomic claims, execution-specific outputs and publication/recovery. | Submission contract; duplicate/concurrent delivery, partial failure and retry tests. Sequential redelivery alone does not establish concurrency safety. |
| CLIENT — `codex/mus-11-artifact-client` | Complete artifact-first studio adapter, waveform/download/list/metadata response mapping and picker consistency. Keep proxy-origin normalization in its own commit and tests. | HEAD; API boundary tests, typecheck, lint and original studio upload/reopen playback. Test API bases with and without `/api`. Current mixed candidate is incomplete. |
| PERFORMANCE — `codex/mus-28-performance-adapter` | Validated note payload/MIDI/pedal adapter and fixtures, with `@tonejs/midi 2.0.28` dependency only. | NOTES contract; MUS-6 runner/typecheck, malformed/empty/sustain/tempo fixtures. Rebuild lockfile without the framework upgrade. |
| TRANSPORT — `codex/mus-17-shared-transport` | Reuse lifecycle handling from `piano/transport.ts` behind the shared source-time interface after MUS-16 characterizes both players. | MUS-16; authored audio/MIDI parity, seek, pause, disposal and load evidence. Separate loop/mix tickets follow. Do not mount a second audible clock. |
| VIEWS — `codex/mus-29-note-details` | Extract reusable roll/keys/staff from the prototype into original-style studio detail components. API/result decoding stays at the adapter edge. Existing piano routes/workspace are held for extraction. | Shared transport, performance adapter and MUS-22 design specimens; original-studio visual comparison, empty/invalid/sustained-note states and source/loop preservation. |
| NAV — `codex/mus-23-studio-docks` | Optional docks and accepted destination, including marketing link/frontend README changes. | Working studio details and design evidence. Do not ship the current `/piano` CTA merely because it exists. |
| UPGRADE — `codex/mus-5-framework-upgrade-review` | Next/eslint-config-next 16.1.4→16.5.0 and framework lockfile changes only. Track justification and compatibility independently; this group is held, not accepted by the inventory task. | HEAD or latest tooling baseline; clean install, lint, typecheck, units and production build. No MIDI or feature changes. |
| CLEANUP — `codex/mus-5-comment-cleanup-review` | Deliberate documentation/comment corrections and unused import removal only. Preserve accurate architectural rationale and lifecycle/musical warnings. | HEAD or latest merged feature base; AST comparison, backend fast suite and human review of comment accuracy. Held outside functional PRs. |

The proposed dependency graph is partial. The tested cumulative slices demonstrate separability; they do not require all backend work to wait for optional model adoption. Frontend tooling and design specimens can proceed concurrently after the inventory gate.

## Explicit shared-file ownership

- `backend/tests/integration/test_artifact_job_flow.py`: NOTES owns empty results/JSON artifact assertions and the `classmethod` monkeypatch correction; SUBMIT owns provider pinning and queue-failure assertions; CLAIM owns the second task invocation equality assertion. Reconstruct each test around its behavior rather than staging the whole file into every PR.
- `frontend/package.json` and lockfile: PERFORMANCE owns only MIDI parsing; UPGRADE owns framework changes; MUS-6 owns new check scripts/runner and their lock entries. Generate each lockfile from the corresponding package manifest. Arbitrary lockfile line selection is not a reliable split.
- `backend/README.md`: DOC owns consolidated documentation links; MODELS owns Python/runtime/requirements/default/checkpoint setup.
- `frontend/README.md`: DOC owns new contract links/caveats; NAV owns recommending the prototype route. The original studio remains the design baseline.
- Functional Python files include unrelated deleted docstrings. Keep those out of feature patches where practical. The isolated feasibility patches below intentionally preserve their exact captured functional files; they are candidates to refine, not polished merge-ready diffs.

## Isolated feasibility checks

Four cumulative source slices were built **outside the working repository** in `/tmp/musicai-split-validation/`, starting from a clean `git archive` of the recorded base. Only captured contents were used. Integration-test hunks were deliberately separated as described above. No optional model inference ran.

| Candidate slice | Tests | Result | Patch |
|---|---:|---|---|
| NOTES only |10|Passed|`01-notes-contract.patch`|
| NOTES+MODELS |10|Passed|`02-optional-models.patch` adds MODELS|
| Previous+HTTP submission precursor |11|Passed|`03-submission.patch`|
| Previous+completed-job guard |11|Passed|`04-completed-guard.patch`|

All patches also passed `git apply --check` and applied sequentially to another clean archive. They are local review aids in the same temporary directory. The candidate source trees and patch hashes are available for inspection. Their test command, from each candidate directory, was:

```bash
/Users/siongang/Code/musicai/backend/venv/bin/python -m pytest -q
```

Each suite completed in 2.63 seconds in this run. A retained HEAD security docstring emitted an invalid-escape deprecation warning. The existing virtual environment was reused; this did not verify fresh dependency resolution. Model calls were mocked and the fixture MIDI bytes are not a readable MIDI file, so these passes do not satisfy MUS-26's real-file/real-model criteria or MUS-27's environment/quality checks. SQLite fixtures do not verify fresh PostgreSQL migrations. No broker outage, concurrent-worker, browser timing or public-release evidence is implied.

To inspect the tested split without modifying the shared workspace:

```bash
mkdir -p /tmp/musicai-split-replay
# Run from the repository. The replay directory must be empty.
git archive 8ac4c01770ec2bc38a03870aca15252f1d279b38 | tar -x -C /tmp/musicai-split-replay
cd /tmp/musicai-split-replay
git apply --check /tmp/musicai-split-validation/01-notes-contract.patch
git apply /tmp/musicai-split-validation/01-notes-contract.patch
/Users/siongang/Code/musicai/backend/venv/bin/python -m pytest -q
```

Apply later numbered patches in order, checking and testing each. The MODELS patch has runtime files; install instructions and benchmark reporting are separately owned review material. Clean installs and readable output validation belong in implementation tickets. The frontend boundaries in the table are plans, not tested isolated slices in MUS-5; MUS-6 and MUS-22 provide current implementation evidence independently.

## Remaining gate

The inventory and preserved split feasibility are sufficient to start scoped implementation. Actual ticket branches/PRs, frontend split validation, full MUS-26 artifact acceptance, optional-model environment checks and removal of unrelated docstring churn from candidate patches remain work. Linear status belongs in Linear; this record is an immutable starting-point audit, not a second active board.
