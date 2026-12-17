# From song to notes

The first design review for [MUS-61](https://linear.app/music-ai-platform/issue/MUS-61/open-one-song-and-explore-its-chords-lit-keys-and-midi-notes) asks a musician to find a chord, hear the voicing and pick out a note by ear. Keep the chord, keyboard and roll in view together. Sheet music can wait.

## Reference board

The user shared these references in several rounds on 16 December 2026. The supplied captures stay in the local design review. The [design decisions below](#design-decisions-to-try) link to public documentation for the reference workflows.

| Capture | What to study |
|---|---|
| OrbKord, import and transport | Group related controls into short runs. Keep the source and play position visible when space gets tight. An example should be playable immediately. |
| OrbKord, G13 and piano | Read the symbol first, look down to see its actual register, then hear the voicing. The stacked tones and the currently depressed keys answer different questions. |
| OrbKord, study mode | Chord boundaries share the notes’ time axis. The cursor ties a sounding note to the harmony. A separate column explains that instant without obscuring the next notes. |
| Ableton Live, arrangement and mixer | Fine separators and aligned edges let events carry most of the color. Time and pitch need stable landmarks when data gets dense. |
| OrbKord, chord anatomy | Keep position, root, chord tones and intervals adjacent to the symbol. |
| OrbKord, key changes | Mark supported local keys on the roll. Let the listener seek to the beginning of a region. |

## First review

The [first pass](review/first.png) was rejected. In the [roll close-up](review/first-roll.png), the ticks, rectangles and tiny vertical keyboard compete with the notes. A large dash takes over the harmony panel between chord estimates. The six equal boxes suggest equally long chords, even though the timestamps tell a different story. The lime and violet palette was also rejected.

The next comparison keeps one song, clock and selection across two layouts.

| Layout | Question to answer | Design reference |
|---|---|---|
| Stage | Can I see the shape of the chord on the keyboard and follow the phrase underneath? | [OrbKord's sideways roll](https://orbkord.net/manual/stage) and the [linked keyboard and roll in ChordViz](https://www.chordviz.ca/midi-visualizer). Keep the piano prominent and the overview quiet. |
| Roll | Can I tell which note entered when the harmony changed? | [OrbKord Study](https://orbkord.net/manual/study) puts analysis beside the timeline. [Moises](https://help.moises.ai/hc/en-us/articles/9570133423772-How-to-use-the-new-Chords-view-Grid-Mode) connects chord changes to musical time. Align each estimate with its onset, leaving gaps where needed. |

If the active chord disappears, check the notes that still sound. A sustained bass or a passing note is useful information even when the harmony is unclear. Listen through a rest and watch for layout shifts. At a glance, the notes should form a phrase before the grid is visible.

## Second review

Start with [Import song](review/import.png) or play the example. The two views below show the same Am7 at 4.60 seconds in *After Hours*. Switch views while paused to compare where the six sounding pitches sit. The chord symbol describes four distinct pitch classes. Select the C major region to hear why the local key estimate spans several chords. Playback uses the same source seconds in either view.

| What to listen for | Desktop | Phone |
|---|---|---|
| Hear the chord, then find A2 and the two Cs on the piano. The overview below the keys shows the contour of the next phrase. | [Stage](review/stage.png) | [Stage with offscreen pitch cue](review/phone-stage.png) |
| Follow the melody over the held chord. Compare the note starts with the chord boundary and the darker pedal tails. | [Roll](review/roll.png) | [Roll with chord details below](review/phone-roll.png) |

Check the [rest before Am7](review/rest.png) against a [single-line melody](review/melody.png). The first shows silence and the previous chord. The second shows the pitch that is sounding and leaves the harmony open. In the [failed link example](review/bad-link.png), dismiss the message to return to the melody or retry the import.

## Design decisions to try

**Go straight from a file to playing it.** [OrbKord's audio workflow](https://orbkord.net/manual/audio-to-midi) distinguishes solo piano from mixes, shows transcription progress, then opens the notes and offers MIDI download. Our first path assumes solo piano. [Moises](https://help.moises.ai/hc/en-us/articles/8583454469276-How-to-Upload-and-Edit-your-track-using-Moises) groups file and link intake under one action. [BandLab's studio](https://help.bandlab.com/hc/en-us/articles/900003008403-Importing-Audio-and-MIDI-Files) accepts MIDI and audio from a picker or by dropping a file. Use one import dialog, explain what leaves the device, and show the work in progress. Keep the last playable song until the new one is ready.

**Keep the current change easy to find.** [Moises chord detection](https://help.moises.ai/hc/en-us/articles/6569274648220-How-do-I-use-Chord-Detection) follows the song and offers different levels of detail. The [mobile chord grid](https://help.moises.ai/hc/en-us/articles/9570133423772-How-to-use-the-new-Chords-view-Grid-Mode) gives an overview. Our compact progression keeps nearby changes visible beside the larger symbol. A time stamp takes the place of a measure number when the source lacks a usable bar grid. [BandLab’s time grid](https://help.bandlab.com/hc/en-us/articles/360022659314-Editing-MIDI-Regions) informed the spacing of note lanes and ruler marks at different zoom levels.

**Keep two timescales visible.** [OrbKord's stage manual](https://orbkord.net/manual/stage) separates a stable reading of a passage from naming every sounding combination. A passing tone should light its key immediately while the harmony can hold steady. An uncertain passage needs an honest gap. The user should still be able to seek and inspect notes there.

**Make the music the navigation.** [OrbKord's study view](https://orbkord.net/manual/study) uses chords and notes as entry points into the piece. A chord should take the listener to that passage. Auditioning a note should leave the transport position alone. A person who has paused on a voicing should be able to change keyboard range without losing it.

**Give every mark a job.** In [Logic Pro's piano roll](https://support.apple.com/guide/logicpro/piano-roll-editor-lgcped471027/10.7/mac/11.0), the vertical axis represents pitch, horizontal position represents onset, and length represents duration. [Ableton Live's editor](https://www.ableton.com/en/live-manual/12/editing-midi/) couples preview, zoom, and note selection. Keep those affordances, simplify the editing tools, and make velocity available as an exact value. Maintain separate cues for the playhead, sounding pitches, pedal extensions, and the user's selection.

**Spend custom design work on musical geometry.** Use native controls for the file picker, dialog, range inputs and buttons. Follow the [WAI media slider](https://www.w3.org/WAI/ARIA/apg/patterns/slider/examples/slider-seek/) and [modal keyboard pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) for time readouts, focus and dismissal. Build the piano around white-key widths, black keys in groups of two and three, and octave landmarks. Test fingers and keyboard navigation on real controls. A dark background and an accent color cannot establish readability by themselves.

**Separate pitch evidence from interpretation.** [Open Music Theory](https://openmusictheory.github.io/triads.html) explains how chord quality and the bass pitch shape a lead-sheet symbol. [Music Theory for the 21st-Century Classroom](https://musictheory.pugetsound.edu/mt21c/JazzChordBasics.html) explains extensions. Start with voicings that can be checked from their notes. A C major triad with E in the bass should read C/E. In Fmaj7 the tones are F, A, C and E, even when C sounds in two octaves. A melody on its own is insufficient evidence for a progression. Neither a confidence percentage nor a claim about the song's key follows from matching a chord shape.

## Review exercise

1. Pause at the first Fmaj7 in *After Hours*. Find F2, C3, A3, C4 and E4. Compare the focused keyboard and all 88 keys at the same width. Check black-key legibility separately with an accidental.
2. Listen to a voicing, select a single note and find its start, duration and velocity. Keep the playhead stable until an explicit seek.
3. Jump forward a chord, play, pause in the middle of a held note, then change the zoom. The readout, keyboard and note selection should stay distinguishable.
4. Repeat on a phone. Watch for clipped symbols, controls that cover music, lost focus and taps falling into the wrong pitch lane.
5. Load a single-line melody, then an invalid link. No made-up chords should appear, and a failed import should leave the last good source available.

The user accepted the second Stage and Roll pass for the piano MVP. [MUS-51](https://linear.app/music-ai-platform/issue/MUS-51) tracks playhead overlap and chord panel jitter.
