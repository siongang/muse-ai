# Save the recording before transcription

[MUS-53](https://linear.app/music-ai-platform/issue/MUS-53) covers the path from import to playback. A failed conversion previously left an empty project. A failed job submission could leave a playable source without a link.

The [recording API](../API.md#create-and-reopen-a-recording) uses a namespaced UUID derived from an import key for the project. The project primary key arbitrates concurrent retries. Conversion uses unique scratch paths, and only the winning transaction publishes the source. Lost commit acknowledgements can be retried. Unreferenced storage after a crash still requires the retention work in MUS-15.

A song still uses Project and its original artifact. The server lists originals. A job link selects one analysis separately. No database migration or new model is required. Deploy the API first. The project-scoped endpoints remain available to old clients.
