## Problem and result

Describe the user or reliability problem and the resulting behavior. Link the Linear ticket.

## Scope

List affected layers, contract or migration changes, and any reason multiple tickets belong together.

## Acceptance evidence

- Ticket acceptance checks:
- Commands and results (frontend check/build, backend fast suite, provider boundary as applicable):
- UI: original studio and changed component images at the same viewport, including narrow/focus states:
- Models: distinguish fake-provider tests from a separate real-model smoke or benchmark:
- Remaining limits and follow-up tickets:

## Review and release

Keep unrelated dependency upgrades and comment cleanup separate. Wait for the Checks workflow to pass before merging. Record migration, rollback or restore evidence when relevant. Never infer real-model quality or playback timing from unit tests alone.
