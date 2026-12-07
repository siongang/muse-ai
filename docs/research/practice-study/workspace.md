# Workspace exploration (historical proposal)

**Superseded layout proposal.** The current decision is to build independent components in the original stems studio. Practice/Study presets and the sketches below are unapproved options. Follow [the current plan](../../PLAN.md) and [design language](../../DESIGN.md).

[Research overview and original screenshots](README.md) · [Rhythm](rhythm.md) · [Engine](engine.md)

## Navigation decision

| Option | Advantage | Where it breaks |
|---|---|---|
| Separate Practice and Study products from Home | Easy to describe each tool | A musician must choose before listening and may have to reopen the song to change tasks. |
| Audio, MIDI and Video tabs | Familiar file vocabulary | Watching hands while muting piano and reading notes requires all three. A hidden video may still be the source. |
| Fully configurable DAW | Flexible for experts | A new listener has to assemble a useful screen. |
| **Song with Practice and Study presets** | Good first layout, fast handoff, optional pinned video | Needs explicit rules about which controls and selections persist. Test whether people discover the second layout. |

Start with **Library → song**. Home has Add recording, recent songs, saved phrases, grooves and a standalone metronome shortcut. A returning player can resume yesterday's loop immediately. Add setlists when organizing saved material becomes painful. Avoid requiring a project name or model choice before listening.

Practice and Study are adjacent switches inside a song. Audio, stems and MIDI describe what can sound. Video, tracks, notes, keys and staff describe what can be seen. Make **Listen to** and **Show** distinct. Hiding a track never mutes it. Opening Study never starts synthetic playback. Enlarging video never changes the mix.

## Walkthrough

1. Drop audio or local video into Library. Open Practice with original sound as soon as playback is possible. For MIDI open Study with the roll and keys. A supported link opens reference playback with its available actions clearly identified.
2. Drag any range and press Loop immediately. Offer Detect beats, Separate parts and Find piano notes independently. Explain when analysis needs upload. Show small per-tool progress and retry. A finished job adds an available layer without changing zoom, sound or playback.
3. When beats arrive, offer Snap to bar with a preview. Keep the existing selection until accepted. Allow free, beat and bar snap, plus a temporary bypass. Click the ruler to seek, drag handles to trim and use a keyboard-accessible start/end editor.
4. Choose Stems and mute piano. Pin the video to watch the hands. Slow to 75%, enable one bar of count-in and save the phrase. A recording without separated parts can still loop, show video and use the click.
5. Switch to Study at the same instant. Select the piano transcription, inspect a voicing and replay the transition. An optional “Hear notes” action temporarily auditions MIDI and restores the mix. Save the explanation with its note IDs and time range. Return to Practice and play over the same two bars.
6. Save drums and bass as a reusable groove. Later start it directly from the metronome. A phrase returns to the source context. A groove can accompany a different exercise.

## Desktop sketches

Both sketches show the same hypothetical local video, selection and clock. Each has one horizontal ruler for time-aligned content. The video dock and inspector sit outside that coordinate system.

```text
Library / Sunday take               [PRACTICE] Study       Save phrase
Play   00:42.6   13.2    75%    Loop 13–14    Snap Bar    Click ●
────────────────────────────────────────────────────────────────────
Rhythm    Follow song   4/4   Count in 1 bar   Click ▾   Save groove
          12          13          14          15       │ Video  ⤢  ×
Overview  ────────────[════│══════════════════)─────── │ ┌──────────┐
Original  ░░░░░░░░░░░░░░░░│░░░░░░░░░░░░░░░░░░░░░░░░ │ │  hands   │
Stems ●                   │                           │ └──────────┘
Piano  M  ──╱╲────╱╲──────│──╱╲────────╱╲──────────── │ Mirror
Bass   S  ─╱╲───╱╲───╱╲───│───╱╲────╱╲────╱╲───────── │
Drums  S  ╷ ╷ ╷ ╷ ╷ ╷ ╷ ╷ │ ╷ ╷ ╷ ╷ ╷ ╷ ╷ ╷ ╷ ╷ ╷ ╷ │
          + Show notes                                │
```

```text
Library / Sunday take                Practice [STUDY]      Save phrase
Play   00:42.6   13.2    75%    Loop 13–14    Snap Bar    Click ●
────────────────────────────────────────────────────────────────────
          12          13          14          15       │ Video pinned
Overview  ────────────[════│══════════════════)─────── │ ┌──────────┐
Chords    Dm7         E7   │      A7/G        Amaj7    │ │  hands   │
Notes                      │     ━━━                  │ └──────────┘
                    ━━━━━━━│━━                        │ Selection
              ━━━          │  ━━━━━━━━━               │ Listen for G♯
          ━━━━━━━━━        │                          │ moving to G
───────────────────────────────────────────────────── │ Replay change
Keys / staff at playhead       Listen to  Stems ▾      │ Hear notes
```

Practice defaults to tall waveforms. Study compresses tracks to an overview and expands the roll. Allow a shared divider to show both. Pinned video survives either switch and can expand to a large view with transport and loop still reachable. On a narrow screen stack video above one primary lane, put details in a sheet and keep transport reachable. Preserve the user's last layout per song. Avoid a panel builder in v1.

## State and failure behavior

Persist song identity, media alignment, selected result revisions and saved passages. Store per-passage source range, name, tags, optional mix, rate and count-in. Keep playback position, selected interval, armed loop and visible viewport distinct. Clicking a chord selects it without overwriting the armed loop. “Loop selection” explicitly replaces it. Keep one transport mounted across layouts. Share playhead, selection, rate, loop, audible source, mix and pinned video. Remember layout-specific panel sizes. Reopen paused.

A missing beat map leaves seconds and free loops. Missing notes offer transcription or MIDI import. A valid empty transcription explains that no notes were found. Failed separation leaves original audio. Uncertain harmony offers alternatives and the underlying notes. A soloed stem with bleed should be described as an estimate. Missing video leaves local audio usable. A newer analysis never silently changes a saved exercise.

## Visual direction

Use Practice Room's warmth and Live's geometry. Try charcoal #22211F, raised lanes #302F2C, ivory text #F4F0E6, pale transport #DFDDD5 with dark text, gold rhythm #F1CA67 and mint playhead #66DDC4. Keep a stable pastel per instrument. Use a bracket and fill for selection, heavier bar lines, lighter beat lines and a single bright playhead. Use tabular digits for bar, beat, elapsed and rate. Keep the transport in one predictable position. Reserve bright gold for rhythm controls. Avoid grain in data, repeated rounded cards and competing accents. Verify contrast, focus order, labels for mute/solo and accessible equivalents for canvas operations.

## Decide with a small usability test

Compare the presets with a media-tab prototype on identical material. Counterbalance the order for five musicians. Ask them to loop two bars while watching hands, remove piano, identify a note, return to practice and reopen the exercise tomorrow. Give no menu hints. Record time to first loop, wrong-source playback, lost selections, help requests and whether they can find a saved groove. A proposed signal to keep presets is four of five completing the handoff unaided with zero lost loops. If people stay in one layout and just toggle Notes, simplify to one workspace with a detail drawer.

## Proposed Linear sequence

Draft only. Keep existing reliability work visible. First inventory unmerged changes, establish checks and split by behavior. Use one issue per row below, split further if independently reviewable, and attach a fixture or recording as evidence. Project names describe outcomes.

| Project | Issue | Done when |
|---|---|---|
| Repeat a real passage | Characterize current players | Same seek, pause, pedal and loop fixture records differences in both paths. |
| Repeat a real passage | Preserve transport across layouts | Switching during playback preserves position, loop and sound without restarting. |
| Repeat a real passage | Play original while jobs run | A delayed or failed job leaves A/B playback usable. |
| Repeat a real passage | Save and reopen a phrase | Reload restores exact range and result revision, paused. |
| Practice in musical time | Add a manual beat map fixture and ruler | Pickup, changing tempo and compound grouping round-trip between time and pulse. |
| Practice in musical time | Correct beat one | Re-anchor, undo and reopen without moving source notes. |
| Practice in musical time | Schedule a following click | Recorded output matches fixture attacks at two speeds through wraps. |
| Practice in musical time | Add bar loops | Two drifting bars end at the next downbeat with no duplicate attack. |
| Practice in musical time | Count in | First entrance lands on the expected pulse once or each repeat. |
| Practice in musical time | Compare automatic trackers | Publish per-category failures, correction time and runtime before choosing a provider. |
| Practice in musical time | Publish a beat-map artifact | Selected provider runs through a scoped job. Free loops survive failure. |
| Play with the band | Expose aligned stems in Practice | Original/stems switch avoids doubling and preserves position. Verify mute and solo. |
| Play with the band | Save a groove from a selection | Stored cut and mix reopen in standalone repeat with a seam preview. |
| Play with the band | Validate pitch-preserving slowdown | Listening and drift tests pass on drums and sustained piano. |
| Follow the hands | Dock uploaded video | Seek, slow and loop keep measured sync with one audible source. |
| Follow the hands | Spike hosted reference playback | Document embed restrictions, rate support, recovery and achievable loop error. |
| Understand the passage | Link note selection to replay | Select a voicing, hear it and return to the backing mix. |
| Understand the passage | Compare chord interpretations | Show supporting pitches and uncertainty on a labeled transition. |

Run the hosted-video feasibility check and beat comparison early alongside design discovery. The first demo can use a hand-marked map, authorized local clip and existing piano result. It should prove the full practice → inspect → repeat interaction before investing in more models. Keep public access controls, migrations and worker recovery as separate release work. Defer automatic groove transfer, full engraving, live capture and generated lessons until the underlying timing and evidence are dependable.
