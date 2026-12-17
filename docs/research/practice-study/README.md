# Learning a recording by ear

Product research · 6 December 2026 · Evidence retained

Current execution lives in [PLAN.md](../../PLAN.md). Current visual decisions follow [DESIGN.md](../../DESIGN.md); the old studio/specimen styling is not approved. Exact layouts in the research are exploratory and have been superseded by the component-first approach.

**Open a song once. Find a passage, hear who plays what, understand it, then play it back yourself.** The passage is the link between Practice Room and OrbKord. Make it possible to move from watching a pianist's hands to inspecting the voicing to practicing over the rhythm section without finding the passage again.

[Workspace flows and delivery plan](workspace.md) · [Beat maps, grooves and evaluation](rhythm.md) · [Playback architecture and performance](engine.md)

Evidence comes from the linked first-party product material, the original five supplied images below, plus the two later references retained in DESIGN.md and our local working tree, including unmerged piano work. These are advertised capabilities and visible interactions. I did not run the paid apps, measure their latency or inspect proprietary internals. Recommendations and test targets are proposals. The original PNGs are design references, with their existing overlays intact.

[Piano tempo experiment](piano-tempo.md) · [Tracker sources and playback clocks](tracker-pipelines.md)

## Practice Room · repeat something worth learning

[Product and FAQ](https://practice-room.app/) · [Release notes](https://practice-room.app/changelog.html) · [Interactive Dilla study](https://practice-room.app/studies/dilla)

The product starts with listening. Drop in a recording, isolate an instrument, slow it while keeping pitch, follow the hands in a synchronized video, repeat a bar and record a take. Detection of tempo and meter makes a musical selection possible even where the band speeds up. Separate drum voices make a very different kind of listening possible from muting all drums. Its native Apple Silicon app runs processing locally. That matters for privacy, offline use and repeat access. Our server jobs introduce a wait we should hide behind immediately playable local media.

Two distinct collections give people reasons to return. A phrase is a bookmark with musical context. A groove is accompaniment you can practice against tomorrow. The screenshot shows named multi-bar loops beside ordinary click sounds, with save and management in the same menu. Release notes describe trimming, swapping and crossfading. This supports starting with real audio excerpts. It does **not** establish that every saved groove is converted to a symbolic drum pattern or automatically warped to an unrelated song.

The Dilla study goes further. It compares voices against a declared pulse, zooms from bars to individual beats and lets the listener audition timing changes. An unusually straight hat can coexist with a strong swing impression across the ensemble. A single swing percentage loses that relationship. Build listening comparisons before analytical dashboards.

The website describes synchronized video and URL import using the musician's own tools. The exact YouTube ingestion path was not verified. Treat uploaded video and hosted embeds separately.

![Practice Room transport, groove picker and pastel stems](images/practice-grooves.png)

The warm near-black background recedes behind broad pastel waveforms. A pale transport strip carries large numeric displays. Gold makes the optional rhythm strip easy to find. Controls line up at the track edge. Borrow the tactile contrast and direct manipulation. Keep texture away from text and waveforms. Separate independent practice tempo from song speed more explicitly than this screenshot does.

## OrbKord · turn a sound into an explanation

[Product, platform differences, audio conversion and Study walkthrough](https://orbkord.net/)

There are two learning timescales. While playing live or following MIDI, the immediate question is which notes form this sound. The display names the chord, spells it in key, identifies bass, inversion and voicing, shows held versus sustained notes, and lights the keyboard alongside notation. Optional bass interpretation and simpler names acknowledge that the same pitches admit several readings. Harmonisation and sequencing support experimentation after identification.

![OrbKord chord display, staff and keyboard](images/orbkord-play.png)

The large symbol answers one question from across the room. Smaller facts let a curious player check it. The two toolbar rows and persistent creation controls compete for space. Put advanced options behind the relevant selection. Keep a compact chord readout available in Practice.

Study changes the question to why a phrase works. A section overview orients the listener, a chord ribbon gives harmonic context, and the roll identifies supporting notes. The side panel connects explanation to a playable interval. Guided stops add exercises. In the supplied example, the E7 reading is useful because the listener can hear G-sharp resolve to G over A7/G. Our first equivalent could highlight those two notes and replay the transition before generating any prose.

![OrbKord Study with passage inspector and guided exercise](images/orbkord-study.png)

There is already competitive overlap. OrbKord advertises desktop system listening, local conversion, video including YouTube links, piano isolation, tempo/bars, score output and multiple parts. Its web offering includes cloud transcription and deeper written lessons. A video tab alone is weak differentiation. A stronger hypothesis is that a musician can save the exact voicing, backing mix, loop and explanation as one repeatable exercise.

## Ableton Live · overview stays visible while detail changes

[Live concepts](https://www.ableton.com/en/manual/live-concepts/) · [Warping](https://www.ableton.com/en/manual/audio-clips-tempo-and-warping/) · [Grooves](https://www.ableton.com/en/manual/using-grooves/)

![Arrangement above selected MIDI detail](images/ableton-arrangement.png)

The arrangement stays horizontally aligned while the lower panel magnifies a selection. Bars above and seconds below provide two ways to locate an event. Neutral flat surfaces, fine divisions, compact numbers, aligned headers and restrained clip color make density manageable. Use the split and draggable divider. Omit routing, sends and production controls from the default view.

Live's warp markers relate audio positions to musical time. Its groove tools can transfer timing and dynamics to other material. For learning, first let the grid follow the performance and preserve the original timing. Changing the performance to fit a grid should be a deliberate audition.

## Moises · separate discovery from playback

[Player guide](https://help.moises.ai/hc/en-us/articles/8583454469276-How-to-Upload-and-Edit-your-track-using-Moises) · [Web player](https://moises.ai/newsroom/product-announcements/new-moises-web-player/)

![Moises home, product navigation and files](images/moises-home.png)

The screenshot is a product launcher. Play and Studio serve different jobs, while files and setlists give return users continuity. Inside a song the guide groups mix controls, chord displays, section loops, speed, metronome and count-in. Borrow the library and contextual controls. Five launch cards would force a premature choice in our smaller product. Put recent passages above the fold.

## Our starting point

The [studio viewer](../../../frontend/src/features/tracks/components/AudioViewer.tsx) already has dark aligned tracks and a sticky ruler. Its project tree and mixer sessions suit managing tracks, but expose more structure than a learner needs. The piano workspace (held local path `../../../frontend/src/features/piano/workspace.tsx`) already groups playback, speed, source, notes and a Study toggle with teal accents and larger panels. Its API adapter (held local path `../../../frontend/src/features/piano/api.ts`) creates a project on audio import and resolves results by job. Local MIDI can bypass inference. Keep those strengths. Open a playable source before analysis finishes, and let results populate the same song.

The [existing plan](../../PLAN.md) prioritizes piano playback. This proposal expands the direction to rhythm and practice, while using solo piano as the first end-to-end test. The current component-first plan adopts the broader direction without claiming mixed-song transcription is ready.

[Finding chords and keys in a piano performance](piano-harmony.md) covers harmonic stability, key changes and an authored evaluation set.
