# Fence job execution and publication by attempt

[MUS-10](https://linear.app/music-ai-platform/issue/MUS-10/claim-jobs-atomically-and-publish-one-result-per-execution)

A conditional job update claims queued or expired work. The database clock determines lease eligibility. Each claim records a UUID and increments the persisted attempt count. A worker must retain a valid claim to transition to queued, failed, or succeeded. The lease extends two minutes beyond the hard time limit so redelivery can wait for a crashed attempt without sharing its output directory.

Handlers return validated file descriptions from private scratch. The publisher prepares and syncs the files, acquires the job row through the fence, writes all artifact rows, promotes the result directory, and commits success and artifact IDs in the same database transaction. The legacy download path checks for an artifact record on new result paths and excludes private scratch. A crash between file promotion and commit can leave unregistered files. They remain inaccessible and can be addressed by the retention work in MUS-15. Committed results are independent of provider availability on redelivery.

The migration preserves older job records. Existing running rows become eligible for reclaim on redelivery after old workers stop. Failed jobs are terminal and can be replaced by an explicit new submission. Recovery of a committed job whose broker message was never published still needs a separate submission recovery mechanism.

Verification covered simultaneous task deliveries using independent sessions, SIGKILL during inference and before publication commit, replay in a fresh process, retry limits, and fresh plus populated PostgreSQL upgrades. A disposable Redis broker and Celery worker also exercised duplicate delivery and redelivery after killing an inference process.
