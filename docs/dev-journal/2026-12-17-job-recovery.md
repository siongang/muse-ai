# Recover a job when its worker or Redis delivery disappears

[MUS-101](https://linear.app/music-ai-platform/issue/MUS-101) builds on
the [attempt fence](2026-12-16-job-claims.md). A fixed 62-minute lease and
broker redelivery alone left two gaps. A dead worker held ownership long
after exit, and a database commit could survive without a Redis delivery.

Isolated workers use a 60-second lease and a separate database session
for a heartbeat every 15 seconds. Renewal requires the same live token as
publication. If a heartbeat loses ownership, the original publisher cannot
expose its files. The publication transaction holds the row lock through
commit. The existing four-attempt limit and terminal states are unchanged.

A separate thread scans from each ready worker so recovery needs neither
a new scheduled Celery message nor a second service. It checks the pinned
capability and provider. It skips a nonempty queue and reserves at most
one eligible job per 10-second pass. PostgreSQL row locking with SKIP
LOCKED protects competing scans. Updating the row timestamp before sending
bounds retries to once per job per 45 seconds, even across restart. There
is no lock held across broker I/O. Delivery can still race normal enqueue
or redelivery, so the existing conditional claim and artifact fence remain
authoritative. No schema migration or changes to job IDs are required.

Recovery assumes the worker is eventually replaced and can reach the same
database, Redis and media. A live but hung process may keep renewing.
This mechanism does not repair lost recordings, restart a host, or enforce
a deadline on a solo Celery task. See the [operator guide](../PORTABLE_DEPLOYMENT.md#what-happens-after-an-outage).
