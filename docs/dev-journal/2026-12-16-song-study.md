# 16 December 2026 · One song at a time

[Decision and interface boundaries](../tdd/song-study.md) · [MUS-61](https://linear.app/music-ai-platform/issue/MUS-61/open-one-song-and-explore-its-chords-lit-keys-and-midi-notes)

The user moved the first release to a single import, playback and chord inspection workflow. We kept the existing studio and added a route that can be reviewed with an example or an actual file. The archived piano route remains untouched.

A browser adapter normalizes MIDI and versioned transcription results. Musical views share a single playback position. Harmony labels are ephemeral estimates derived from the currently loaded notes. Keeping these estimates local avoids a new inference service and leaves the server chord capability unavailable until a provider exists.

The example and MIDI path work independently of the transcription infrastructure. Audio still needs the API and worker, and direct links depend on the file host. The [review brief](../research/song-study/README.md) records the supplied images, design rationale and open visual decisions.

Reopening a WAV from the project's own download link exposed a collision between an original named `converted.wav` and the converter's output. The upload endpoint now reserves that name, stores the incoming bytes separately, and records their actual location while preserving the display filename. Integration tests verify both byte streams for lowercase and mixed-case extensions.

After the first visual review, we replaced the prominent grid and boxed progression with a choice of two layouts. Stage prioritizes the piano. Roll aligns chord durations with the MIDI notes and uses the same playhead. Changing the view preserves the current song and playback state. The user accepted these layouts for the piano MVP. [MUS-51](https://linear.app/music-ai-platform/issue/MUS-51) tracks playhead overlap and chord panel jitter.
