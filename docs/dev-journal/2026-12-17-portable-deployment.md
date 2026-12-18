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

Docker is absent on this Mac, so Linux amd64 image building, Compose orchestration,
MinIO integration, home-lab resources and private gateway verification remain to be run.
The native S3 test used Moto rather than the MinIO binary. Native timings cannot establish
the target host's inference capacity. No remote infrastructure was contacted or deployed.
