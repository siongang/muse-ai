# Muse AI (need to think of a new name after meta's agent)

Learn music from recordings through aligned stems, playable notes, musical loops, video and saved passages. The original compact stems studio is the frontend foundation. We are building reusable components before choosing the final arrangement.

## Run locally

Follow [backend setup](backend/README.md) for FastAPI, Redis and the worker, then [frontend setup](frontend/README.md) for Next.js. Open [the studio](http://localhost:3000/studio) or [API docs](http://localhost:8000/api/docs). The separate piano-route prototype is held in the local recovery checkout.

## Build and contribute

Start at [the documentation index](docs/README.md). Read [the build plan](docs/PLAN.md), [architecture](docs/ARCHITECTURE.md), [design](docs/DESIGN.md) and [development process](docs/DEV_PROCESS.md). [Linear projects and tickets](docs/planning/README.md) track the work. Read [the current change review](docs/CHANGE_REVIEW.md) before extending unmerged code.

## Model credits

Existing providers use [Spotify Basic Pitch](https://github.com/spotify/basic-pitch) and [Demucs](https://github.com/facebookresearch/demucs). Held optional-provider experiments and their measured comparison are distinguished from registered capabilities in [capabilities](docs/CAPABILITIES.md) and [benchmark evidence](docs/PIANO_BENCHMARK.md).
