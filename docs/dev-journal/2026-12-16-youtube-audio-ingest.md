# 16 December 2026 · Authorized YouTube audio ingest

[MUS-82](https://linear.app/music-ai-platform/issue/MUS-82) adds an opt-in source endpoint that accepts a video ID within an existing project. The API validates the project and request before calling the downloader. A per-request private directory holds the download until the shared source ingest service validates, converts and registers it. The durable source records video and downloader provenance.

Study queues the existing piano transcription job from the resulting artifact ID. The same artifact download path supplies original playback on reload. Backend tests simulate retrieval and convert an authored local WAV. Live retrieval requires platform and applicable rights-holder authorization.
