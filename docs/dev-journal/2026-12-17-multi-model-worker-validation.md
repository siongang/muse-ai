# Multi-model CPU worker validation

**Tickets:** MUS-56, MUS-96, MUS-99. **Dependency for future capacity controls:** MUS-100.

The default private deployment still starts one Transkun CPU worker. The
opt-in `all-models` Compose profile starts Transkun, Demucs and Basic Pitch
with dedicated provider queues and isolated model dependencies. The API
and all workers share a Redis broker and PostgreSQL. The local adapter
shares a persistent media volume; the MinIO override clears the media
mounts for every worker and the API.

Each solo Celery worker has its own one-job concurrency. The profile can
therefore run three jobs concurrently. A shared CPU/GPU admission policy
remains MUS-100. DuET remains a separate noncommercial evaluation runtime.

## Local real-model evidence

On the Apple Silicon Mac, Colima ran native Linux arm64 for API, web and
Transkun, and Linux amd64 through Rosetta for Demucs and Basic Pitch.
All three provider readiness leases were visible to the lightweight API
in one Compose project and each job was submitted to its pinned provider.
The five-second excerpt of the repository's piano demo was used for a
functional API/job/artifact smoke. The Demucs inputs in this smoke are
solo piano, so this does not benchmark mixed-song stem quality.

| Provider | Installed version | Wall time | Results | Peak container memory (bytes) |
| --- | --- | ---: | --- | ---: |
| Transkun | 2.0.1 | 8.12 s | MIDI and 20 note events | 3,316,060,160 |
| Basic Pitch | 0.4.0 | 11.09 s | MIDI and 39 note events | 905,003,008 |
| Demucs htdemucs | 4.1.0a2 | 4.60 s | Four readable audio stems | 1,472,884,736 |

The local smoke submitted jobs sequentially while all three workers were
ready. The two MIDI artifacts were parsed and note events verified as
nonempty. Four Demucs MP3 stems (vocals, drums, bass, other) were fetched
and inspected with FFprobe. Each output retained project, source and job
lineage and the executed provider/version. Local container peak memory
includes the cgroup's memory/cache and these short-clip results are not
capacity limits or accuracy measurements.

The Demucs checkpoint downloaded from its configured upstream repository
was `955717e8-8726e21a.th` with SHA-256
`8726e21a993978c7ba086d3872e7608d7d5bfca646ca4aca459ffda844faa8b4`.
Basic Pitch's packaged TensorFlow saved model directory
`saved_models/icassp_2022/nmp` had the following SHA-256 checksums:

- `saved_model.pb`: `eaa25c91c431c91100c416a2c018663f4c635f28fa19529c4ff5e14c18aa29c9`
- `variables/variables.data-00000-of-00001`: `f5d12cd7245fecea0c956c963751f3519c263615ea954b5948d5e8c9c3376f9b`
- `variables/variables.index`: `356aa1a00095cf2dba17386144e8b289cb04195ae090aa7f324312b08220115e`

The one-command startup was also validated with the user's private local
Compose configuration, with all three providers available via authenticated
API discovery and anonymous health access denied.

## Storage and parallel native amd64 evidence

A subsequent full mixed-architecture local rehearsal ran the same images in
both filesystem and actual MinIO configurations. The API, Transkun, Demucs
and Basic Pitch containers had no mounts in the MinIO stage. All three
pinned jobs succeeded in both storage modes and the downloaded artifacts
passed the same lineage and parser checks.

| Provider | Filesystem job wall time | MinIO job wall time |
| --- | ---: | ---: |
| Transkun | 9.22 s | 8.19 s |
| Basic Pitch | 11.11 s | 12.15 s |
| Demucs | 4.62 s | 5.58 s |

The native Linux amd64 GitHub workflow run 50218743118 passed its real
multi-model worker job, which submits all three jobs before waiting. A
separate full multi-model CI test now also exercises the MinIO profile.
