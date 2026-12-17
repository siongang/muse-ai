# Song study

- Status — second Stage and Roll pass accepted for the piano MVP, with playhead overlap and chord panel jitter tracked under MUS-51
- Anchor — [MUS-61 · Open one song and explore its chords, lit keys and MIDI notes](https://linear.app/music-ai-platform/issue/MUS-61/open-one-song-and-explore-its-chords-lit-keys-and-midi-notes)
- Related — [MUS-28 · import](https://linear.app/music-ai-platform/issue/MUS-28), [MUS-50 · piano](https://linear.app/music-ai-platform/issue/MUS-50), [MUS-51 · roll and harmony](https://linear.app/music-ai-platform/issue/MUS-51)

## Why

A musician who hears an interesting change should be able to pause, recognize the chord shape and isolate a single pitch. Opening the example should demonstrate the complete interaction before asking for a recording.

## Scope and success

Open `/study` under the studio route group. The example, a local MIDI file and a browser-readable direct MIDI link work without the API. A recording requires a configured transcription worker. A successful import replaces the song. A failed or canceled attempt leaves the current song available. The bare study route opens the example. Refreshing a recording link reopens the project, job and selected result artifacts. Local MIDI remains in memory. No edits, library persistence, staff or account workflow is required for this review.

## Design

| Boundary | Responsibility |
|---|---|
| [Import adapter](../../frontend/src/features/study/import-song.ts) | Inspect the file before dispatching it. Direct links load in the browser, without site credentials. The file host must permit access under [browser cross-origin rules](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS). A share page, player embed or streaming page is unsupported. |
| [MIDI decoder](../../frontend/src/features/study/midi-song.ts) | Convert sequence times into source seconds. Preserve retriggers and pedal release. Exclude the standard percussion channel from the pitched display. |
| [Recording adapter](../../frontend/src/features/study/transcribe-audio.ts) | Create a project, upload a source artifact, submit a transcription job and poll for results. Resolve scoped MIDI and versioned note IDs from that job. Use CC64 only for key-release data. Server work can continue if a client stops waiting. Retrying may create a new project. |
| [Playback](../../frontend/src/features/study/study-player.ts) | Schedule the recording and synthesized notes through the shared [audio engine](audio-engine.md). For recordings, start on the original and allow audition of the transcription in place. Keep one source audible at normal speed. Drive the view from the audio clock and release the session on source replacement. |
| [Harmony](../../frontend/src/features/study/harmony.ts) | Compute a local estimate from note events when the song changes. Group nearby events, discount pedal residue, compare weighted pitch classes to known shapes and preserve the bass. Sparse or unsupported groups can yield gaps. |
| [View](../../frontend/src/features/study/study-workspace.tsx) | Keep selection, keyboard range and zoom separate from transport position. Show a sounding note from its start up to its exclusive sound end. A pedal tail can outlast the physical key release. |

## Recording runtime

Run FastAPI and the Celery worker from the same [solo piano environment](../../backend/README.md#transkun-for-solo-piano). The [pinned runtime](../../backend/requirements-transkun.txt) includes Transkun V2. This workflow sends `params.provider_key` as `transkun_v2` and checks the job's provider before accepting its artifacts. Set `MUSICAI_MIDI_TRANSCRIPTION_PROVIDER=transkun_v2` on both processes when other clients should use it by default. Use a separate Redis database for workers running the legacy stems environment.

The client limits MIDI to 4 MiB and audio to 50 MiB. Recordings can last up to 30 minutes. The API also checks decoded duration before creating an artifact. Study allows 75 minutes for upload, queueing and processing.

Before submission, **Cancel import** stops the request. After submission begins, **Stop waiting** leaves the worker running. Study reads the receipt even if the listener closes the dialog. If a new project's job response is lost, one bounded read checks for exactly one matching transcription. Multiple matches or an incomplete page leave submission unconfirmed. The app never submits a second job automatically.

Only the latest confirmed project, source and job IDs are kept in tab-scoped session storage until opened. When storage is disabled the receipt lasts only while Study stays mounted. Refresh does not poll the saved receipt. Use **Check transcription** and **Open recording** to replace the playing song.

The [revision adapter](../../frontend/src/features/study/study-reopen.ts) verifies the source, producer and result IDs on reload. Legacy piano links redirect to Study. A failed job retains original playback with explicit retry. When a retry finishes, the listener chooses when to open its notes. A lost retry response leaves the outcome uncertain, so the interface asks the listener to check the project. The API has no idempotency token for user retries. Audio-only WebM is validated on the server, including recordings mislabeled as MP3.

## Comparing the layouts

Open `/study?view=stage` for the keyboard and chord overview, or `/study?view=roll` for the time-aligned notes and chord track. Use the view control to move between them during playback. This leaves the song and its player mounted. Both layouts use the same analysis and selected note. The range control changes the keyboard only. For repeatable checks initialize it with `keys=focus` or `keys=full`.

The shared engine lives in [audio-engine/core](../../frontend/src/features/audio-engine/core). The study route has its own [source adapter](../../frontend/src/features/study/player-source.ts) and [synthesized piano](../../frontend/src/features/study/piano-sound.ts). Switching the display does not switch engines. The SoundFont experiment on the MUS-59 branch measures scheduling and cancellation separately.

## Tradeoffs

A short grouping window stabilizes slightly staggered attacks. A rapidly changing line, an arpeggio with little overlap or a dense recording can produce a missed or ambiguous label. A pedaled arpeggio can contribute repeated tones across octaves. The [key estimator](../../frontend/src/features/study/key-analysis.ts) marks supported local passages only. Unknown sections stay blank and neither chord nor key estimates are persisted. [MUS-45](https://linear.app/music-ai-platform/issue/MUS-45) covers richer alternatives and saved evidence. [MUS-59](https://linear.app/music-ai-platform/issue/MUS-59) remains responsible for evaluating sampled MIDI instruments. This review uses locally synthesized tones.

## Delivery and verification

Use the [listening and layout exercise](../research/song-study/README.md) and the [frontend checks](../../frontend/README.md). Test a MIDI file, its direct URL, a single-note melody, silence, a bad link and a real job from the browser. Compare playback and seeking on the same source, including a replacement during playback. The [release plan](../PLAN.md) still requires restricted staging, durable media, recovery and access controls before public recording uploads.


## Private review checks

Run `STUDY_URL=http://localhost:3000/study node tests/song-recovery.mjs` from the frontend. This uses authored audio and intercepted API results to test retries, interruptions, empty results and revisions. `STUDY_AUDIO=/path/to/piano.wav node tests/song-study.mjs` additionally requires the real API, broker and Transkun worker. The latter creates a new local project and job.

In an unannotated 124.12 s recording, a real import and replay yielded 1,333 MIDI notes and 160 pedal events. Coverage of the chord estimate rose from 29% to 62% with the arpeggio rule. This measures labeled time only. Estimated key and chord names still need listening review. The private playback synth uses buffers sized for each pitch and timbre with a six-second ceiling. A matched render exposed 14 short buffers in an 11 s passage before this change. The updated render reached the intended sound end for all events in the full fixture.
