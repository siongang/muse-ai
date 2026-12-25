# Muse

Muse helps pianists learn from recordings and bring what they hear into their own playing. Start with [Song Study](http://localhost:3000/study) for MIDI and solo piano, or open the [stems studio](http://localhost:3000/studio) to work with tracks. The [roadmap](docs/PLAN.md) connects these tools in one Practice and Study workflow.

## Run locally

Follow [backend setup](backend/README.md) for FastAPI, Redis and the worker, then [frontend setup](frontend/README.md) for Next.js. Open [the studio](http://localhost:3000/studio) or [API docs](http://localhost:8000/api/docs). The separate piano-route prototype is held in the local recovery checkout.

## Build and contribute

Start at [the documentation index](docs/README.md). Read [the build plan](docs/PLAN.md), [architecture](docs/ARCHITECTURE.md), [design](docs/DESIGN.md) and [development process](docs/DEV_PROCESS.md). [Linear projects and tickets](docs/planning/README.md) track the work. Read [the current change review](docs/CHANGE_REVIEW.md) before extending unmerged code.


## Model credits

[Spotify Basic Pitch](https://github.com/spotify/basic-pitch) is the registered MIDI transcription provider. [Demucs](https://github.com/facebookresearch/demucs) (htdemucs) is the registered stem-separation provider. Piano trials also use [Transkun](https://github.com/Yujia-Yan/Transkun) (Yujia Yan and Zhiyao Duan, [ISMIR 2024](https://arxiv.org/abs/2404.09466)) and the ByteDance high-resolution piano model (Qiuqiang Kong, Bochen Li, Xuchen Song, Yuan Wan, and Yuxuan Wang, [arXiv:2010.01815](https://arxiv.org/abs/2010.01815); inference checkpoint from [piano_transcription_inference](https://github.com/qiuqiangkong/piano_transcription_inference)).
