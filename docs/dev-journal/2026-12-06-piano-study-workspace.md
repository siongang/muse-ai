# Piano study workspace (historical)

The separate-page composition below is superseded by the [component-first studio decision](2026-12-06-component-foundations.md). The artifact and timing work remains relevant.

The current studio turns uploaded files into objects in a saved tree and uses those objects to
build audio tracks with mixer controls. The project model can also own uploaded and derived
artifacts independently of that tree. The existing MIDI job already accepts an uploaded source
artifact and publishes its results under the same project.

Develop a piano workspace over the existing project, job, and artifact APIs. A link identifies
the project and a specific transcription job. That job's source audio and derived note events
give the watching and studying views a shared timeline. Keep the DAW route during development
and keep stem separation available as a separate capability.

The [execution plan](../PLAN.md) records the proposed rollout and product
benchmark. This entry records the design decision. It does not describe an implemented workspace.

The first workspace will focus on playback. A dedicated note scheduler will drive the MIDI
timeline, illuminated keys, and staff snapshot from one position. Study mode will use the
same playback state. The existing clip scheduler can continue to serve the mixer.

The first implementation serves the player at `/piano`. A saved result opens by project
and job ID. The player uses MIDI import or the versioned note-event artifact, with note
and pedal handling shared by the scheduler and visuals. The backend produces the MIDI
and JSON together and pins the effective provider in jobs created through the API.
