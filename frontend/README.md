# Frontend

Start with [Song study](http://localhost:3000/study) to play the example, import a MIDI file or inspect the chords in a solo piano recording. The [implementation guide](../docs/tdd/song-study.md) describes how the roll, keys and playback fit together.

## Run locally

Use Node 22 in `frontend/`. The example and local MIDI work with just the frontend. For recording imports, start Redis, the API and a Celery worker using the [Transkun V2 solo piano runtime](../backend/README.md#transkun-for-solo-piano). Study requests `transkun_v2` explicitly. Direct links must point to files that allow browser downloads from the app’s origin.

```bash
npm ci
cp -n .env.example .env.local
npm run dev
```

Open [the studio](http://localhost:3000/studio). Point `NEXT_PUBLIC_API_BASE_URL` at the backend if you use a different address. See [package.json](package.json) for the available build and lint scripts.

## Review components in Storybook

Use Node 22.12 or newer in the Node 22 series. After `npm ci`, run `npm run storybook` and open [Muse Storybook](http://127.0.0.1:6006/). The stories run without a backend, audio device or uploaded files. They use system fonts and silent fixtures. Start with **Workspace → Shell** for Practice, Study, transcribed and audio-only layouts. **Foundations → Studio** shows the theme. **Controls** contains shared buttons, levels, panel dividers and segmented controls. **Workspace** also contains the transport, piano guide and timeline in isolation. **Legacy** keeps the previous keyboard and track controls available for comparison. For live import and playback, run `npm run dev` and open `/workspace` or `/workspace?view=study`.

Use **Controls** to change the starting state, **Interactions** to inspect the steps in a test, and **Accessibility** to review automated findings. Check narrow widths, Tab order and visible focus by hand as well.

```bash
npx playwright install chromium
npm run test:storybook
npm run build-storybook
```

The test command runs the stories in headless Chromium and fails on interaction errors or accessibility violations. The static build goes to `storybook-static/`. Both commands run independently of the dev server.

Place each typed `*.stories.tsx` file beside its component under `src/`. Import the component directly, supply deterministic data and keep preview state in the story. Add representative states and a `play` test for the main interaction. Keep API calls, playback and private recordings out of the fixtures.

## Code entry points

- [App routes](app) contain the studio and project screens.
- [API client](src/api-client) and [adapters](src/adapters) connect screens to the backend. New processing flows should follow the [artifact API contract](../docs/API.md).
- [Audio engine](src/features/audio-engine/core/README.md) documents playback and timing for the existing studio.
- [Upload feature](src/features/audio-upload/README.md) documents the current frontend upload components.


## Reproducible checks

Use Node 22 and install the committed dependency lock with `npm ci`. Run `npm run check` for lint, typecheck and unit tests, or `npm run build` for production compilation. Individual commands are `npm run lint`, `npm run typecheck` and `npm run test:unit`. The pinned tsx runner executes Node tests. API tests mock fetch and verify request/response/error/polling behavior; engine lifecycle tests use a fake engine to cover disposal and superseded initialization. Existing adapter, object-tree and type scripts retain their assertions in grouped tests; console examples are not backend or browser-audio timing evidence.

This toolchain uses Next.js and eslint-config-next 16.5.0.

For the song study browser check, start Next.js and run `node tests/song-study.mjs` from `frontend/`. Set `STUDY_URL` for another local port. Set `CHROME_EXECUTABLE` if Chrome is outside its default macOS location and Playwright Chromium is unavailable. With the API and worker running, set `STUDY_AUDIO` to the absolute path of a piano recording to exercise actual upload, transcription and playback. That optional test creates a project and stores the recording in the configured backend.
