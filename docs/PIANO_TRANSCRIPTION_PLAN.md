# Piano Audio to MIDI Playback

The [long-term product](PRODUCT_VISION.md) analyzes a song's harmony and the melodic lines of individual instruments. The first release takes a solo piano recording to a playback workspace with three synchronized views: a MIDI timeline, piano keys that light up, and a grand staff that shows the pitches at the playhead. Playback is useful before chord or melody analysis is available.

## Product benchmark

[OrbKord's audio-to-MIDI flow](https://orbkord.net/#audio) opens a transcription in its player. Its keyboard and staff present the notes being played, and its roll lets the listener move through the file. [Study mode](https://orbkord.net/#study) adds analysis and guided practice in a separate view.

Test the same recordings in both products once both flows are available. Ask a pianist to find a fast run on the roll, slow it down, and name the pitches using the staff and keys. Scrub to a chord and confirm the three views agree on which notes are sounding. Compare time to first playback, how easy it is to find the passage again, and whether transcription errors make it hard to follow.

## Codebase direction

| Area | Decision |
|---|---|
| Project and artifact persistence | Keep the existing project ID and use one performance per new piano study project initially. The source audio artifact and the selected transcription job identify the result to open. A rerun creates a new result and leaves saved results addressable. |
| Upload and transcription | Use the existing project-scoped upload, worker, dispatcher, and MIDI provider contract. The piano path starts from the source audio artifact. Stem extraction can become a separate preprocessing option for mixed recordings. |
| Current DAW frontend | Build a dedicated piano route and entry flow in Next.js. The current upload writes an object tree and the project page maps it to mixer tracks. Replace these dependencies for the piano workflow with a typed adapter over project artifacts and job results. Keep the current route available while developing the piano workspace. |
| Playback and visualizations | Build a note scheduler and shared transport instead of extending the clip scheduler. Reuse the Web Audio clock if it supplies the needed timing. The timeline reads note events, while the keyboard and staff draw from the same active-note state. Screen components never schedule sound or read model output directly. |
| Analysis | Attach versioned chord, voicing, and melody results to the exact note-event artifact they analyze. Use timestamps and note IDs for annotations and chat. Keep transcription available if analysis is pending, unavailable, or fails. |
| Worker setup | The shared requirements currently install Demucs and its dependencies. Give the piano workflow a documented install path that can run with the chosen transcription model and its dependencies without installing Demucs. |

Keep note times relative to the source recording. One piano part is enough for the first release. Future parts can retain their own instrument identity and artifact lineage on that same timeline. This lets a later study view switch between a part and the full arrangement without changing the playback position.

Use one reference MIDI file to build the first player before choosing a transcription provider. Map the fixture and the backend transcription to the same performance data. Make opening a user's MIDI file the next file input once that adapter is proven. Add live MIDI and live audio later, when the player can handle a stream of note events that arrive during the performance.

## 1. Verify and compare transcription

Start with a short piano take that has both recorded audio and the original performance MIDI. Add a few excerpts with fast runs, repeated notes, dense chords, and sustain. Include a phone recording for a listening comparison. Use recordings we can retain as fixtures. If using [MAESTRO](https://magenta.tensorflow.org/datasets/maestro), use its published evaluation split where comparable and follow its noncommercial data terms. Keep at least one independently recorded pair to check how the models behave outside that dataset.

| Model | What to verify |
|---|---|
| [Spotify Basic Pitch](https://github.com/spotify/basic-pitch) | Run the existing provider first. Check the installed package API and fix the seconds-to-milliseconds conversion before taking baseline scores. Verify which settings are actually applied and record the package and model versions. Treat amplitude as a velocity input. Leave confidence unset unless the provider has a documented reliability estimate. |
| [Transkun V2](https://github.com/Yujia-Yan/Transkun) | Start with the packaged checkpoint. Record its version, whether it emits MIDI sustain events, and how its key releases compare with the reference. Upstream documents that the packaged checkpoint was trained without extending notes by the pedal duration. |
| [ByteDance high-resolution piano transcription](https://github.com/bytedance/piano_transcription) | Run the [inference package](https://github.com/qiuqiangkong/piano_transcription_inference) with the published note-and-pedal checkpoint. Verify timing, sustain, and cold-start cost. |

Run each candidate against the same WAV files. Record the code and checkpoint versions, checkpoint hash, redistribution terms for both code and weights, runtime and device, cold and warm latency, and peak memory if measurable. Start on the local CPU and measure GPU only if it is available and needed for the expected latency. Keep experimental dependencies out of the shared requirements while checking PyTorch and platform compatibility.

With reference MIDI, report note-onset precision, recall, and F1 (pitch match within 50 ms), plus offset-aware F1 (50 ms or 20% of reference note duration, whichever is larger). Report explicitly whether note offsets are key releases or pedal-extended. Evaluate sustain separately when the reference has CC64. Listen to the same excerpts at the same speed and note missed bass notes, extra notes, repeated-note errors, and timing shifts. Record runtime as processing seconds per audio minute alongside the quality results.

**Exit check** — A saved comparison includes at least one actual prediction from each candidate that runs, any reproducible setup blockers, and a recommendation based on both listening and measured results. Keep Basic Pitch available and choose the piano default after the comparison. A model that needs impractical hardware or has unresolved checkpoint terms can remain experimental.

## 2. Connect the selected model to the existing job

Add a provider behind `midi_transcription`. Register it by key and keep model imports inside `backend/app/providers/`. The API and frontend continue to ask for the capability. Keep provider-specific options out of the shared contract unless clients need them. Pass the canonical source WAV to the worker and preserve the same time origin as the uploaded recording.

1. Upload to `POST /api/projects/{project_id}/artifacts/source-audio` and use the returned `artifact_id`.
2. Create a job with `capability: "midi_transcription"` and `input.input_artifact_id`. Poll its project-scoped job endpoint.
3. Read the successful job's `output.artifact_ids` to resolve the MIDI download and the structured notes. Save a link that identifies the project and selected job, and resolve its source from the job input so a refresh reopens the same result.

Publish the MIDI and a versioned JSON note-event representation. Keep the current CSV available for existing artifacts and consumers. During implementation, expose a typed read path for JSON and identify its format explicitly if it shares the `note_events` artifact type. Agree on this minimum contract:

- Source duration and all event times in seconds relative to the beginning of the recording.
- Notes with stable IDs within the result, MIDI pitch, start and end times, velocity, and optional documented confidence. Record whether ends represent key release or include pedal sustain.
- Optional sustain CC64 events when available. Preserve the pedal and note semantics of exported MIDI and avoid applying sustain again to already-extended notes.
- Source artifact ID, producing job ID, and provider, package, checkpoint, and parameter metadata. Every generated file has an artifact record, and jobs return artifact IDs.

Publish results only after the required files are readable. Cover invalid audio, unavailable providers, failed jobs, and valid transcriptions that contain zero notes. Keep zero notes distinct from a job failure so the screen can explain the result.

**Exit check** — A normal local upload runs through the worker with a real provider and returns readable MIDI and note data with matching lineage and timing. Verify the piano setup works without Demucs. Add a regression test for the contract and keep a real-model smoke run separate from the fast suite.

## 3. Build the first playback workspace

Build a focused piano view in the existing Next.js app. Start by playing and seeking within one reference MIDI file with all three views visible. Then connect the same view to a real upload. The player consumes the same note contract regardless of the provider.

- **MIDI timeline.** Draw note pitches and lengths against time in seconds. Include a scrubbable playhead, zoom, and a loop selection. Use Canvas 2D for the visible note grid and keep playback and timeline controls keyboard accessible.
- **Piano keys.** Illuminate the pitches at the playhead and leave them visible when paused. Reconstruct held notes when seeking into a passage and account for pedal sustain when the source provides it. Use the same note and pedal semantics for visuals and sound.
- **Grand staff.** Show a snapshot of the active pitches on treble and bass staves. Use a display clef split for the first version and a consistent accidental spelling when the key is unknown. A rendering library such as [VexFlow](https://vexflow.com/guide/) can draw those notes. Meter, rhythmic engraving, hand assignment, and printable scores are separate work.
- **Transport.** Give source audio and synthesized MIDI the same playback position. Use an audio clock to schedule notes and drive the views. Try a suitably licensed piano sample set. Include play, pause, seek, and loop, with a slower speed for learning.
- Expose upload, queued, transcribing, ready, no notes, and failed states. Keep the download available alongside the roll. Use one recording per view.
- Add falling notes as a view of the same timeline if they make the performance easier to follow. Keep the main timeline, keyboard, and staff together in the first playback view.

**Exit check** — On known MIDI and then on a real upload, pause on a passage and verify the MIDI timeline, keyboard, and staff agree. Seek into a held note and across a pedal release, then slow down and loop the passage. Verify the views and playback stay together and stop cleanly. Refresh, reopen the same result, and download the MIDI without requiring a mixer session or object-tree write. Confirm a failed job and an empty transcription each show the right recovery path.

## 4. Add Study mode

Once playback works, give the listener a view for selecting, zooming, and looping a passage in more detail. Open it at the current playback position and carry the selection back to the player. Add chord symbols, bass notes, and melodic annotations as analysis results become available. Start with a short real excerpt with a run and an audible chord change. Show uncertainty when the notes support multiple readings.

For later passage questions, pass the selected range and transcription revision to a backend read service. Have the response link back to timestamps or note IDs so a pianist can play the evidence. Uploaded video, YouTube source support, and mixed arrangements can follow as separate inputs.

## Build and deploy the same workflow

Start with an access-restricted staging site. Use the same FastAPI and Celery code paths as local development, with separate API and worker processes, PostgreSQL, Redis, and durable storage shared by the API and worker. A single host with a persistent volume is enough for the first staging deployment if the model benchmark fits that machine. Set the public API origin deliberately. Prefer one browser origin with a reverse proxy that routes API requests to FastAPI and enforces upload limits. Test byte-range audio requests so seeking works on the hosted site. See the [Next.js self-hosting guide](https://nextjs.org/docs/app/guides/self-hosting#reverse-proxy).

| When | Work and acceptance checks |
|---|---|
| As we build the first workflow | Put typed API requests and note decoding behind one frontend adapter. Exercise the roll with a reference fixture and an actual API response. Pin the effective provider when a job is created, persist the model version with the artifacts, and test that switching the default leaves existing jobs and saved results tied to the intended model. |
| Before staging | Fix fresh database provisioning and verify upgrade of an existing database. Run migrations explicitly during release and keep schema creation at startup for development only. Pin the deployed runtimes and dependencies. Back up the database and artifact storage and verify that a restored recording still opens. |
| Before inviting testers | Make broker and worker failures visible. A failed enqueue must lead to a recoverable state. Duplicate deliveries or retries must publish at most one result for a job. Verify this with Redis unavailable during submission, a worker stopped mid-job, and a process restart after successful publication. Track queue age, job duration, and failures. Correlate logs by job ID and keep upload data and internal paths out of user-facing errors. Celery recommends idempotent tasks when using late acknowledgements. [Celery task guide](https://docs.celeryq.dev/en/stable/userguide/tasks.html#acks-late) |
| Before public uploads | Authorize project, job, and artifact access for each user. Disable the legacy download-by-path route in public mode or route downloads through the same ownership checks. Enforce upload size, decoded duration, and job limits. Set retention and deletion rules. Verify that one user cannot read another user's results and that excessive or invalid uploads do not occupy the worker indefinitely. |

Staging should prove that one real piano upload reaches the roll, playback still seeks after a refresh, and the MIDI remains downloadable after redeploying the API and worker. Measure upload and WAV conversion separately from queue wait and inference. Conversion currently runs inside the upload request. Move it into worker processing if the supported files exceed the host's request budget. Record the model's latency and memory with the staging workload before choosing worker size or adding GPU capacity.
