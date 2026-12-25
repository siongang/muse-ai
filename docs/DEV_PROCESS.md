# Development process

Applies to frontend, backend, model experiments and infrastructure. Linear tracks execution. Repository documentation records durable contracts, decisions and setup. Build independently reviewable components and follow the component-by-component design review process in DESIGN.md.

## Before starting

Read [the plan](PLAN.md), [architecture](ARCHITECTURE.md), [design](DESIGN.md) and the issue. Backend changes also require [capabilities](CAPABILITIES.md), [relevant Tech Debt issues](https://linear.app/music-ai-platform/view/786b00f7-5fb7-4cf6-97c2-f7e86438309c) and [API guide](API.md). State a two-to-three-sentence plan for changes spanning more than two files. Identify layers and verify their dependency rules. Check the working tree before editing. Current unmerged work has an [audit](CHANGE_REVIEW.md). Never reset or overwrite it to make a ticket easier.

## Ticket readiness

A ticket states the user or reliability problem, one bounded outcome, scope and starting code, target layers, acceptance checks, validation evidence and real blockers. Model experiments specify dataset, comparison, runtime and adoption criteria. Uncertain platform behavior gets a short feasibility ticket before a production promise. Avoid implementation dates and estimates until scope and baseline are understood.

Use Backlog for planned work, Todo for ready work, In Progress for active implementation, In Review for a concrete PR and Done after merge and acceptance evidence. Keep one implementation ticket active per contributor unless independent work benefits from concurrency. This is an initial team convention and can be revised. Link real blockers instead of inventing a total project ordering.

For existing implementation risks, search Linear first. Add the **Tech Debt** label to the existing issue or file one with impact, evidence and a verifiable exit condition. Track progress and resolution there. Keep feature requests in their product projects.

## Branch and PR

Create codex/mus-N-short-description by default. Each PR should implement one ticket outcome or explain why closely coupled tickets belong together. Use small preparatory PRs when a change cannot be reviewed comfortably in one sitting. Do not split into nonfunctional fragments solely to lower a line count. Model benchmarks, dependency/framework upgrades, general cleanup and UI integration are different review concerns. Keep comment-only churn out of a functional patch. Preserve comments that explain musical semantics, lifecycle hazards and architecture constraints.

For architectural changes record a dated decision in dev-journal. Update the owning contract document in the same change. A UI review ticket compares two or three treatments of one component family using the same fixtures and source references. Collect feedback on that concrete comparison, refine preferred details and record the decision in DESIGN.md. The old studio/specimen styling and piano card shell are not approved precedents. Check a small assembled context between rounds, then integrate reviewed components in small PRs against actual artifacts. Do not regenerate a whole platform per review. Visual feedback and technical checks are separate acceptance evidence.

PR descriptions lead with the problem and resulting behavior. Include linked issue, scope, contract/migration impact, acceptance evidence, commands and results, UI images where relevant and unresolved limits. Avoid claiming a model or whole recording workflow works solely because mocks pass.

## Layer rules

API endpoints call services and schemas. Services coordinate persistence, storage and lightweight capability metadata. Job handlers resolve execution through registries and publish artifacts. Providers alone import model libraries and do not import DB models or services. Agent tools call the same services as HTTP and never run inference inline. Known current deviations are recorded in the audit and submission-service ticket.

Every produced file is a registered artifact. Derived files carry parent, project, producing job and actual model metadata. Confidence is native, explicitly documented heuristic or null. Job output carries artifact IDs. A source upload has no parent. Preserve old results when rerunning.

## Verification

Use checks proportional to the behavior changed. Backend contract changes need meaningful upload-job-artifact coverage and invalid/unavailable/empty cases. Lifecycle changes need duplicate delivery, enqueue failure and restart checks. Migrations need fresh and populated PostgreSQL tests. The fast suite should not import or execute optional ML models. A separately marked real-model smoke verifies the actual environment and readable outputs.

Frontend changes need typecheck, lint and meaningful unit/integration coverage where behavior is at risk. Playback work uses authored MIDI/pedal and impulse fixtures before real recording listening. Verify controls with keyboard, paused state and seek into sustained notes. UI integration verifies no lost source, clock or loop during resize and panel changes. Documentation-only edits need link, reference and consistency checks.

Run `npm ci` then `npm run check` from frontend for lint, typecheck and authored unit tests; `npm run build` verifies production compilation. Use Node 22. For the fast backend suite, create a Python 3.11 virtual environment, install `backend/requirements-test.txt`, then run `python -m pytest -q` from root. It uses fake providers and requires no model packages, checkpoints, database server, broker or API key. Run `python scripts/check_provider_imports.py` from root to check the provider-only ML import boundary without importing application code. Model runtime installs remain separate. Do not disable rules globally to create a green baseline.

The Checks workflow runs frontend checks/build and backend fast tests/boundary checks on pull requests and pushes to main/master. The import guard covers ordinary imports and common literal dynamic imports in backend/app; it is a static guard, not a runtime sandbox. Keep MODEL_MODULES updated when adopting a model library. The PR template requires acceptance evidence and original-versus-changed UI images. Require both named jobs in branch protection before relying on them to prevent merges; adding a workflow alone does not configure GitHub protection. Hosted execution and protection must be verified on a real PR. The fast-test lock pins the resolved environment; update it deliberately in a clean Python 3.11 environment after changing requirements-test.in.

## Definition of done

Acceptance checks pass, evidence is attached, appropriate checks pass, migrations and contract docs agree, reviewers can understand the patch, and the PR is merged. A known blocker has an issue and owner before claiming a release is ready. Unmerged working-tree code remains a candidate implementation, even when its unit tests pass. Deployment adds restore/redeploy evidence. Public uploads additionally require authorization, resource limits and retention behavior.

## Documentation ownership

Use one authoritative page per concern, linked from docs/README.md. Keep exact schema fields in code and explain the contract in API.md and COMPONENTS.md. Research retains sources and uncertainty, not execution status. Journal entries are historical. Linear owns status, priority and assignees. Update the initial local ticket snapshot only when reconciling planning metadata, not as a parallel task tracker.

Extend the existing owning document first. Use a [technical design document](tdd/README.md) for a new cross-component contract when one is needed. For smaller changes, use the Linear ticket for rationale, scope and verification. Link the TDD to its anchor ticket and the ticket back to the TDD. Use the existing product roadmap for milestones and Linear for execution status.
