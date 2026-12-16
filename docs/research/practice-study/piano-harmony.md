# Finding chords and keys in a piano performance

[Research question · MUS-67](https://linear.app/music-ai-platform/issue/MUS-67) · [Implementation experiment · MUS-69](https://linear.app/music-ai-platform/issue/MUS-69) · 16 December 2026

If a pianist holds C, E and G and touches D on the way to E, the D should light immediately. The musical question is whether the underlying chord changed. A separate, slower question is whether the passage has established a tonal center. Keep the answers independent.

## What to derive from the literature

| Question | Evidence and implication for the player |
|---|---|
| Is this extra pitch part of the harmony? | In [Hutchinson’s chapter on passing tones](https://musictheory.pugetsound.edu/mt21c/PassingTones.html), melodic context matters. Compare notes on both sides. A brief addition with no bass or supporting voice change is weak evidence. A separately attacked seventh between two triads can be a real chord even when short. |
| Where does the chord begin? | [Dynamic Chord Analysis for Symbolic Music](https://www.labri.fr/perso/mrobine/papers/robine-RRHS.ICMC09.pdf) considers successive candidate readings. Test a short look-ahead across note-on and release events. Penalize a label change supported only by a release. Allow a fresh chord attack to override the previous reading. |
| What belongs in the name? | [Jazz chord basics](https://musictheory.pugetsound.edu/mt21c/JazzChordBasics.html) provides a vocabulary for spelled chord members and extensions. Keep root, bass, written intervals and actually sounding pitches separate. C/E has E in the bass, C as root, and E as the third. A bass outside the chord calls for a slash label without an invented inversion number. |
| Has the piece changed key? | [Tonicization versus modulation](https://musictheory.pugetsound.edu/mt21c/TonicizationVersusModulation.html) describes the ambiguity of short cadences. One secondary dominant or a brief V–I pair is weak evidence of a new key. Require further support through multiple chord intervals. |
| What should the player expose? | [OrbKord Study](https://orbkord.net/manual/study) links a time-aligned chord lane to a playhead inspection view and exposes harmonic change density. Keep the held pitches inspectable during rests in the analysis. Mark the span of a supported key reading and let the musician seek to it. The manual describes interactions. It does not document the underlying algorithm. |

## First engine experiment

1. Preserve source seconds, note identity, key release, pedal release and velocity. Decode pedal once. Ignore percussion. Treat a MIDI tempo map or key signature as authored context where present. Audio estimates can have ragged releases.
2. Consider tightly staggered attacks together. Weight depressed notes above pedal residue and cap the effect of repeated octaves. Score candidate roots and qualities by covered evidence, missing defining tones, bass and continuity. Keep silence and insufficient evidence as gaps. Retain the separate list of sounding pitches.
3. Resolve short spans using neighboring harmony and independent attacks. A blanket minimum duration erases real fast chord changes. For a longer-term comparison, evaluate a sequence decoder against the simpler rules with identical candidate sets, including an unknown state. Avoid requiring a beat grid when detection is unreliable.
4. Estimate key on a longer window. Compare the distribution of pitch classes against all twelve major and twelve minor candidates. [Temperley’s analysis of key profiles](https://davidtemperley.com/wp-content/uploads/2015/11/temperley-mp99.pdf) motivates testing capped pitch-class presence and a cost for rapid key changes. Compare against a simple scale-fit plus cadence baseline. Include an explicit challenge for relative major and minor, raised leading tones and tonicization. [music21’s key analysis reference](https://music21.org/music21docs/moduleReference/moduleAnalysisDiscrete.html) documents biases across profile choices. A best score alone cannot justify a confidence percentage.
5. Start a region only when enough pitched evidence, a separation from the runner-up and several compatible neighboring decisions agree. Reset across a long silence. Keep the region boundary approximate. A cadence requirement will miss modal music and some pop loops. Record those misses alongside false modulations.

These are our design choices. The references supply concepts and test questions. Write the implementation independently. This investigation adds no third-party code, weight files, textbook tables, screenshots or recordings. Check redistribution terms separately for any future corpus, software or copied profile data.

## Reproducible checks

Use a velocity of 80, no pedal unless specified, and seconds from the start. Run each fixture through both local MIDI and transcribed-note paths. Evaluate symbol, bass, onset and end separately. The expected readings below are authored test targets, not an accuracy estimate.

| Input | Failure to catch | Expected reading |
|---|---|---|
| MIDI 48 from 0 to 1, 52 from .035 to 1, 55 from .07 to .38 and .36 to 1, 62 from .45 to .65 | A late start or a brief Cadd9 over the held chord | C over the whole second, with D still visible |
| Three separately attacked groups of .2 s each, [48,52,55], [43,47,50,53], [48,52,55] | A duration filter deletes all three | C, G7, C |
| C, C7, C with complete re-attacks and a .2 s seventh chord | A smoothing rule erases a real extension | Three distinct attacks |
| Repeated C in the pedal, then F–G–B–D above it with fresh F bass | Old pedal takes over the root or bass | G7/F, with the ringing C still available in the note view |
| C F G7 C Dm G7 C C followed by Am Dm E7 Am Dm E7 Am Am, one attack per second, .9 s duration | Relative minor reads as C throughout, or a new key appears at every chord | C major then A minor, with tolerance around the change |
| Silence, a single line, or one repeated triad | False certainty from a small sample | No inferred key |

The initial recognizer on the rolled fixture began C at 70 ms on the MIDI path. On the transcription path it split at .45 s into C and Cadd9. It dropped all three .2 s changes on the transcription path. A first revision corrected the fixtures but split a separate 18-second Transkun excerpt into 34 spans instead of 13. Labeled time fell from 46.1% to 42.0%. This is a fragmentation warning. The excerpt lacks an independently annotated harmony track, so neither count tells us which chord names are correct.

## How to decide whether an improvement is real

- Annotate separate held-out passages with a musician, including an acceptable alternate name, ambiguous spans and approximate key boundaries. Compare original MIDI against transcription of the same performance wherever possible. Do not tune and evaluate on the same songs.
- Report duration-weighted root accuracy, quality and inversion accuracy, seconds labeled and seconds left unknown. Report false splits and missed changes separately. [mir_eval’s chord metrics](https://mir-eval.readthedocs.io/latest/api/chord.html) distinguish over- and under-segmentation and different chord vocabularies. Count unsupported chords separately when the vocabulary excludes a symbol.
- For keys, record time-correct tonic and mode, coverage, false changes per minute and boundary error. Report relative-major errors separately. A silent estimate and a confident wrong key are different outcomes.
- Test at the transition itself. Listen to the original bass, the held pitches and the proposed chord. Show the evidence behind a label. Treat reduced flicker with worse note evidence as a regression.
