# Music Assistant

Music Assistant is moving toward a tool for studying songs and individual instrument parts. The first iteration will take a solo piano recording, transcribe it to MIDI, and open a playback view with a MIDI timeline, illuminated keys, and staff notation.

The backend already supports project-scoped uploads, background transcription jobs, and downloadable artifacts. The current Next.js studio is an audio workspace. The new piano roll is planned in the [piano transcription execution plan](docs/PIANO_TRANSCRIPTION_PLAN.md).

## Run locally

1. Follow the [backend setup](backend/README.md) to start FastAPI, Redis, and a Celery worker.
2. Follow the [frontend setup](frontend/README.md) to start the Next.js studio.
3. Open [the studio](http://localhost:3000/studio) or [the API docs](http://localhost:8000/api/docs).

## Project docs

- [Product direction](docs/PRODUCT_VISION.md)
- [Architecture and layer rules](docs/ARCHITECTURE.md)
- [Capabilities and provider status](docs/CAPABILITIES.md)
- [API contracts](docs/SCHEMAS.md) and [processing workflows](docs/WORKFLOWS.md)
- [Frontend API migration](docs/FRONTEND_API_MIGRATION.md)
- [Development process](docs/DEV_PROCESS.md) and [known issues](docs/TECH_DEBT.md)
- [Agent architecture](docs/AGENT.md) and [tool contracts](docs/TOOLS.md)
- [Development journal](docs/dev-journal)

## Credits

The existing processing providers use [Spotify Basic Pitch](https://github.com/spotify/basic-pitch) for transcription and [Demucs](https://github.com/facebookresearch/demucs) for stem separation.
