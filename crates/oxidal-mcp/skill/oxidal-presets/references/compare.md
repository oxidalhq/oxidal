<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# Compare, undo and practise

## Work that can be taken back

Start a `session` before a group of changes. Use `checkpoint` before each risky step.

- `preview` shows what would go back and what would stay. Show it to the player before `undo`, `discard` or `keep`, and send the `review` ID that it returned.
- Imported songs, splits, kept takes and taste notes stay. Say so before you make them.
- `undo` without a session takes back the last `adjust` only.
- After an interruption, start with `status`. Do not repeat a change before you know whether it landed.

## Which one is better?

Measurements narrow the choice. Only the player can say which one is better, so let them choose blind:

1. `audition` with `status` lists sounds, recordings and the comparison that is open. There is one for the whole device. Never discard one that you did not start.
2. `inspect` checks the passage of the dry recording. Then `start` with the original first and two alternatives.
3. Ask `status` until it is ready. The player listens in Library, DI and reamps, Blind audition.
4. Send the `vote` first. `reveal` comes after it. A comparison that has been revealed takes no vote.
5. Offer to `keep` the winner as a new preset. Save the reason with `save_preference` only if they want it remembered.

Make the alternatives differ in one thing that you can name. Three sounds that all differ in five ways teach nothing.

## Repair a sound

After the reveal, `tone` works on the three takes:

| Action    | Use it for                                                                          |
| --------- | ----------------------------------------------------------------------------------- |
| `compare` | What differs between two versions                                                   |
| `repair`  | One proposed change for one goal, such as `noise`, `gate`, `mono`, `mix`, `lighter` |
| `match`   | How far each take is from up to four sections of a song                             |
| `mix`     | Where the backing track may cover the guitar                                        |
| `family`  | Alternatives for one block, with the rest held still                                |
| `combine` | One preset from scenes of several                                                   |
| `photo`   | A pedalboard from a picture                                                         |
| `export`  | The recipe as text, without the captures                                            |

Every answer is a proposal. Review it, then build it with `build_preset` or `edit_preset`.

**Photos.** Write down what you can read, in signal order, and mark what you guess. The search returns gear with similar words, which can be another product. Compare the names yourself. If the pedal is not on the device, say so and offer the closest one as a substitute.

## Practise

`practice` with `coach` compares a recorded take with a tempo. Ask for one clearly picked note on each beat. It reports timing and picking strength, suggests a tempo and picks the best of several takes. A take with low confidence gets no score. Accents and recording delay move the readings, so talk about trends.

`practice` with `start` prepares several rounds of blind comparison. Agree on the number of sounds, the storage and the time before you start.
