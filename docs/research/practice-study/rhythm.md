# Musical time, the click and the groove library

[Research overview](README.md) · [Engine](engine.md)

## What a musician should be able to do

Press **Loop 2 bars** in the middle of a solo. Hear the current and following measure repeat. Turn on a count-in, slow to 75%, mute piano and keep the original drummer. Save the passage as a phrase. Save just drums and bass as a groove. Tomorrow, open the metronome without loading the song and play scales against that groove.

These actions have different prerequisites. Free A/B loops and a fixed click need no analysis. Snapping to beats needs pulse timestamps. Bar loops and accents need downbeats. Subdivisions need grouping. A saved audio groove needs a clean cut and a repeat length. Measuring the drummer's placement needs reliable per-voice attacks and an explicit reference.

## Why a BPM field fails

Suppose downbeats are at 10.00, 12.00 and 14.20 seconds in 4/4. A fixed 120 BPM loop ends at 14.00 and cuts 200 ms. The two-bar selection is [10.00, 14.20). At 75% it lasts 5.60 wall seconds. The second downbeat is 2.667 seconds after launch. Schedule each actual beat the same way. Never accumulate rounded periods. A constant mean tempo could match both endpoints and still miss the middle.

Even perfectly spaced beats can put the accent on beat three. A pickup can precede bar one. In 6/8 a player may want two dotted-quarter pulses, each divided into three eighths. Store the pulse unit and grouping explicitly. Allow 3+2 versus 2+3, meter changes, silence, partial final bars and stretches without a convincing pulse. Leave uncertain regions free. Never derive bar one from sample zero or tempo from the MIDI export default.

## Proposed data contract

Source seconds remain authoritative for unmodified media. Store a versioned beat map with increasing source times, beat IDs, optional bar number and position, downbeat flags, meter segments with pulse units/grouping, support gaps and provenance. Allow unknown values. Retain native confidence only when meaningful. Keep note attacks, releases and pedal data at their original times.

Example excerpt, with intervening beats omitted for readability.

```json
{
  "schema_version": 1,
  "meter": [{"from": "b33", "signature": "4/4", "unit": "1/4", "groups": [1,1,1,1]}],
  "beats": [
    {"id":"b33","seconds":10.0,"bar":9,"pulse":1,"downbeat":true},
    {"id":"b34","seconds":10.49,"bar":9,"pulse":2,"downbeat":false},
    {"id":"b37","seconds":12.0,"bar":10,"pulse":1,"downbeat":true},
    {"id":"b41","seconds":14.2,"bar":11,"pulse":1,"downbeat":true}
  ]
}
```

Interpolate fractional pulses between adjacent trusted anchors. Invert the same mapping for the ruler. In a seconds-linear view uneven beats take different widths. In a bars-linear view map **every** lane through the inverse, including waveform bins. Start seconds-linear. Never silently stretch audio when editing the ruler.

Follow the [backend boundaries](../../ARCHITECTURE.md). Add a beat-tracking capability independent of transcription. A registered provider processes canonical WAV inside a job. Only providers import model libraries. Register every generated file, including the map, as a project artifact with source parent, job, model/checkpoint and parameters. Return IDs. Run in parallel with optional transcription and separation. Keep human overrides as revisions with base-map identity and edit history. Preserve original estimates. A MIDI file with explicit tempo and signature events provides a separate map candidate. Distinguish authored metadata from parser defaults.

**Correction is part of release quality.** Let the player tap a pulse, mark “This is beat 1”, halve/double the pulse, choose grouping, drag an anchor between locked neighbors, audition the click, undo and save. Preview which bars change. Default saved passages to fixed source endpoints plus the map revision. Offer explicit re-snap after edits. A wrong estimate must never destroy a good loop.

## Detection experiment

Compare a manually tapped baseline, a simple constant-period baseline, [Beat This! paper](https://arxiv.org/abs/2407.21658) and [implementation](https://github.com/CPJKU/beat_this), and a meter-constrained decoder such as [madmom's joint downbeat tracker](https://github.com/CPJKU/madmom/blob/main/madmom/features/downbeats.py). Beat This! predicts beat and downbeat positions without requiring DBN decoding. A constrained decoder can regularize pulses when allowed meters are known, but can force the wrong grouping. Neither output alone settles notation, pickup numbering or the intended conducting pulse. Beat This! publishes MIT-licensed code and weights. Its paper reports strong beat and downbeat F1 alongside weaker continuity scores, so measure continuity and bar-phase errors before relying on it for click or loop snapping. Madmom provides a comparison baseline. Its code uses BSD terms and the published [model and data files](https://github.com/CPJKU/madmom#license) use CC BY-NC-SA 4.0. Check code, weights, runtime compatibility and redistribution separately before adoption.

Start with 24 authorized excerpts, four each of steady pop, live swing, expressive piano, compound meter, pickups/silence and changing meter or sparse attacks. Add full tracks for drift and runtime. Have two musicians mark beats, downbeats, grouping and genuinely ambiguous stretches. Keep alternate acceptable pulses and hold out entire songs. Compare original mix first. Try drum stems only where available and measure added latency and bleed.

Report per-category beat and downbeat F1 at ±70 ms, signed median and p95 absolute error in ms, uninterrupted correct bars, half/double errors, wrong beat-one rate, and time to correct a four-bar loop. One-to-one matching prevents double credit. Listen blind to count-ins and seams at two speeds. Log cold/warm time, memory and failures. A 60 ms miss can pass F1 and sound terrible as a click. Choose a default using listening and correction burden. Suppress automatic bar snapping where evidence is poor.

## Three rhythm tools with distinct behavior

1. **Click.** Free mode has BPM, meter, accents and sound. Follow mode uses actual song beats and shows local tempo read-only alongside playback speed. Offer pulse, subdivisions or sparse backbeats, independent gain, and a visual pulse. Count in once by default using the first selected bar's spacing scaled to speed. Allow count-in every repeat for drills. For a mid-bar start preserve phase or offer snap.
2. **Saved audio groove.** Store source and stem IDs, mix snapshot, half-open cut, meter, bar count, map revision, trim, seam treatment, title and tags. Audition last-to-first and adjust boundaries without losing the attack. Start with standalone repetition at original timing and a speed control. An independent practice clock may run when the song is stopped. Explicitly choose which plays. A free cut can be saved without guessing its bars. Handle missing source with relink or a retained authorized render.
3. **Transfer and analysis.** Later, align a groove to a different song using compatible meter and anchor-to-anchor stretching or a symbolic pattern. Preview mismatches. For each voice retain raw attack, reference pulse, subdivision, signed residual, velocity estimate and reliability. Compare straight, original and adjustable timing. A hit 24 ms late on a 500 ms pulse is +0.048 pulses. At a 625 ms target that becomes +30 ms if preserving proportional feel. Let users hear the difference. Keep flams and ghost notes. Never force a triplet into the nearest straight sixteenth.

The [Dilla example](https://practice-room.app/studies/dilla) uses the hats as a useful reference. Display the reference and sample count beside distributions. Compare against an independent grid too. A reference estimated from the same hits can hide their variation. Separation leakage, onset ambiguity and model latency can exceed the offset being discussed. Avoid claims of player intent or millisecond accuracy without validation. [Live's groove controls](https://www.ableton.com/en/manual/using-grooves/) are a useful precedent for separating timing strength from dynamics.
