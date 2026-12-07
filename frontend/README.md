# Frontend

The Next.js studio currently provides project navigation, audio uploads, waveform display, and playback. The [piano transcription plan](../docs/PIANO_TRANSCRIPTION_PLAN.md) describes the proposed piano roll.

## Run locally

Start the [backend](../backend/README.md) first. From `frontend/`:

```bash
npm ci
cp -n .env.example .env.local
npm run dev
```

Open [the studio](http://localhost:3000/studio). Point `NEXT_PUBLIC_API_BASE_URL` at the backend if you use a different address. See [package.json](package.json) for the available build and lint scripts.

## Code entry points

- [App routes](app) contain the studio and project screens.
- [API client](src/api-client) and [adapters](src/adapters) connect screens to the backend. New processing flows should follow the [artifact API contract](../docs/FRONTEND_API_MIGRATION.md).
- [Audio engine](src/features/audio-engine/core/README.md) documents playback and timing for the existing studio.
- [Upload feature](src/features/audio-upload/README.md) documents the current frontend upload components.


## Reproducible checks

Use Node 22 and install the committed dependency lock with `npm ci`. Run `npm run check` for lint, typecheck and unit tests, or `npm run build` for production compilation. Individual commands are `npm run lint`, `npm run typecheck` and `npm run test:unit`. The pinned tsx runner executes Node tests. API tests mock fetch and verify request/response/error/polling behavior; engine lifecycle tests use a fake engine to cover disposal and superseded initialization. Existing adapter, object-tree and type scripts retain their assertions in grouped tests; console examples are not backend or browser-audio timing evidence.

This tooling change does not change the existing application styling or upgrade Next.js.
