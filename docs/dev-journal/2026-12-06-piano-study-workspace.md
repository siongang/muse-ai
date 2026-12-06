# Piano study workspace

The current studio turns uploaded files into objects in a saved tree and uses those objects to
build audio tracks with mixer controls. The project model can also own uploaded and derived
artifacts independently of that tree. The existing MIDI job already accepts an uploaded source
artifact and publishes its results under the same project.

Develop a piano workspace over the existing project, job, and artifact APIs. A link identifies
the project and a specific transcription job. That job's source audio and derived note events
give the watching and studying views a shared timeline. Keep the DAW route during development
and keep stem separation available as a separate capability.

The [execution plan](../PIANO_TRANSCRIPTION_PLAN.md) records the proposed rollout and product
benchmark. This entry records the design decision. It does not describe an implemented workspace.

The first workspace will focus on playback. A dedicated note scheduler will drive the MIDI
timeline, illuminated keys, and staff snapshot from one position. Study mode will use the
same playback state. The existing clip scheduler can continue to serve the mixer.
