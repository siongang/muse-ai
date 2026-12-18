# Portable private CPU deployment

**Tickets:** MUS-56, MUS-96, MUS-97, MUS-99, MUS-98. **Base:** published main ec6b24e.

The initial deployment has separate Next.js, FastAPI and one model-worker image.
PostgreSQL owns job claims and artifact metadata; Redis owns queue delivery and expiring
worker readiness. The API has no model libraries. One provider is pinned before queue
publication. An isolated worker validates its runtime, subscribes only to its provider
queue and advertises readiness while it is alive. Existing development commands continue
to use local discovery and the legacy queue unless isolation is selected. The legacy queue
must be drained before switching deployments.

The filesystem adapter preserves existing root-relative keys. The S3 adapter publishes the
same keys, materializes input into an attempt scratch directory, and streams output media
through the API. Publication remains under the winning attempt fence. A transaction failure
can leave immutable unpublished objects that are absent from the artifact catalog.
Original/canonical source keys remain in source metadata. The transfer utility takes a
quiescent database as the authoritative list and compares SHA-256 content before cutover.
No model provider needs object-store configuration.

## Native rehearsal evidence

A disposable local Apple Silicon macOS arm64 stack ran two distinct Python processes,
fresh PostgreSQL migrations through revision 20261217_0007 and a dedicated Redis broker.
The lightweight API environment contained no Torch, Transkun, Demucs or Basic Pitch.
The separate worker used Transkun 2.0.1 and Torch 2.9.1 on CPU. The packaged checkpoint
sha256 was `50a80010effc2a59ffcd068a95cd2b29bd7f23a27a3515bc3ccd209c89a3d44c`.

A five-second excerpt of the repository's existing study piano demo was converted to WAV
with FFmpeg. Both the local filesystem and a disposable Moto S3-compatible server
produced 20 note events, readable MIDI, valid versioned note JSON, and the same canonical
audio/MIDI/note SHA-256 digests. The worker received the job on `provider.transkun_v2`.
Original upload was byte-identical, source waveform returned and nonzero HTTP byte ranges
matched full canonical audio bytes. Artifact records retained source lineage and actual
provider metadata.

| Mode | Processing seconds | End-to-end job seconds |
| --- | ---: | ---: |
| Local filesystem | 5.67 | 6.13 |
| Disposable Moto S3 endpoint, separate API/worker scratch | 4.90 | 6.12 |

A repeat of the object-storage rehearsal sampled worker RSS every 250 ms during
startup and inference. Peak sampled RSS was 2,021.6 MiB (approximately 2.0 GiB),
with 20 note events and matching output hashes.

The filesystem rehearsal restored a quiescent PostgreSQL dump into a fresh database and
copied media into a relocated root, then restarted the API. Redis was restarted with AOF.
The restored job, artifact IDs, source and derived hashes, and HTTP byte range matched
the original. This was a completed-job recovery test; abrupt in-flight worker recovery
and broker delivery after interruption need the container rehearsal.

## Container rehearsal

With the user's approval, Homebrew installed Colima 0.10.3 and Docker CLI 29.10.2,
Compose 5.8.1 and buildx 0.39.1. A dedicated Colima arm64 Linux VM used six virtual
CPUs, 10 GiB RAM and an 80 GiB data disk. The QEMU amd64 Node build encountered a
segmentation fault; the ARM build and native GitHub amd64 runner provided separate
architecture evidence. Rosetta was not installed. ARM dependencies are separately
locked, and the ARM ncls source build needed a temporary compiler toolchain.

`MUSICAI_PLATFORM=linux/arm64 deploy/compose/ci.sh` completed successfully with all
three arm64 images. Protected gateway denied anonymous health access and served the
web/API to the tester. PostgreSQL migrated from empty, Redis and the worker started,
and the demo excerpt produced readable MIDI and 20 notes. Recreating the containers
with existing volumes and restoring a matched backup into a fresh Compose project
preserved source/job/artifact IDs, provenance, hashes and range response. The same
image bytes then processed the fixture on actual MinIO with independent writable
scratch (no mounts on the API or worker). MinIO reported RELEASE.2026-12-14T00-10-59Z
from the pinned public Chainguard image index.

| Docker runtime | End-to-end job seconds | Notes |
| --- | ---: | ---: |
| Linux arm64 Colima, filesystem | 11.22 | 20 |
| Linux arm64 Colima, MinIO | 12.34 | 20 |
| Native Linux amd64 GitHub runner, filesystem | 15.19 | 20 |
| Native Linux amd64 GitHub runner, MinIO | 17.23 | 20 |

The two ARM container runs produced identical SHA-256 values for original and
canonical audio, MIDI and note JSON. The local worker cgroup peak sampled during
inference was 3,271,168,000 bytes (about 3.05 GiB including container memory/cache).
The native amd64 build and filesystem restore passed in GitHub run 50212798131;
that run failed only on an unavailable MinIO registry reference. GitHub run
50213446842 subsequently passed the complete amd64 filesystem, recreation, restore
and MinIO rehearsal using the new image. The checks workflow also passed.
A separate disposable ARM Compose project killed the idle worker, submitted a job
while the old lease was still live, and confirmed it remained queued through a
Redis restart. Starting the worker consumed the persisted message and published
two new artifacts with the same source lineage. This exercises queued recovery
across worker and broker interruption. The cgroup peak after the recovered job
was 3,242,696,704 bytes. Target-host capacity, multi-worker operation, abrupt
in-flight recovery and browser saved-study reopen remain separate verification.
No actual home-lab infrastructure was contacted or deployed.
