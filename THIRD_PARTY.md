# Third-party licensing

The repository-level GNU Affero General Public License, version 3
(AGPL-3.0-only) covers Oxidal's original code and documentation. It does not
replace the licences of dependencies or grant rights to presets, captures,
models, impulse responses, artwork or trademarks.

The [LV2 plugin catalogue](docs/lv2-plugins.md) lists Oxidal's effects, the
optional Linux effect collections, their project sites and Debian package names.

## JUCE

Optional native components build against JUCE 9.0.7. JUCE is not vendored in
this repository. It is offered under AGPLv3 or JUCE's own end-user licence.

Oxidal uses JUCE under AGPLv3, which matches the repository's licence. A binary
linked with JUCE is distributed under AGPLv3. Anyone building or distributing a
JUCE-linked component must independently comply with the JUCE terms that apply
to them.

The JUCE-linked boundary covers the native TONE3000 adapter and the optional C++ Pitch comparison build. See [`native/tone3000`](native/tone3000) and
[`native/pitch`](native/pitch) for their build-specific notices.

The repository includes patches with excerpts of JUCE source. Those excerpts
remain subject to the applicable [JUCE licensing terms](https://juce.com/get-juce/).

## TONE3000 source code

The native adapter builds against release v0.0.14 of the
[TONE3000 plugin](https://github.com/tone-3000/tone3000-plugin), licensed under
the MIT License, with exactly the submodule revisions that release records. See
the [source manifest](native/tone3000/sources.json) for the exact revisions.
TONE3000 source is not relicensed by Oxidal. A2-Lite and A2-Full captures run on
[nam-a2-engine](https://github.com/tone-3000/nam-a2-engine) (MIT, TONE3000),
built from source. Its test captures and golden outputs, covered by its
`NOTICE`, are neither built nor shipped. The retained licence and contribution
notices are in:

- [`native/tone3000/LICENSE-TONE3000`](native/tone3000/LICENSE-TONE3000)
- [`native/tone3000/LICENSE-NAM-A2-ENGINE`](native/tone3000/LICENSE-NAM-A2-ENGINE)
- [`native/tone3000/LICENSE-STAGE`](native/tone3000/LICENSE-STAGE)
- [`native/tone3000/NOTICE-split.md`](native/tone3000/NOTICE-split.md)
- [`native/pitch/NOTICE`](native/pitch/NOTICE)

## Oxidal Splitter

The ARM64 application bundle includes the following components. The paths in
the last column are relative to `splitter/current/notices/` in that bundle.

| Component                                  | Source notice                                                                               | Bundled file                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------ |
| ONNX Runtime 1.23.2, Microsoft Corporation | [MIT licence](thirdparty/demucs-onnx/onnxruntime/LICENSE)                                   | `ONNX-Runtime-LICENSE`               |
| ONNX Runtime dependencies                  | [Microsoft's third-party notices](thirdparty/demucs-onnx/onnxruntime/ThirdPartyNotices.txt) | `ONNX-Runtime-ThirdPartyNotices.txt` |
| demucs-onnx, Hamidreza Sadeghi             | [MIT licence](thirdparty/demucs-onnx/demucs-onnx/LICENSE)                                   | `demucs-onnx-LICENSE`                |

The x86-64 preview omits the Splitter runtime. Neither archive contains
model weights. The [model source and licence notes](thirdparty/demucs-onnx/model-source-and-licence.txt)
describe the separate files used for testing. The [Demucs maintainer](https://github.com/facebookresearch/demucs/issues/508#issuecomment-1663033356) describes the weights as research only.

## Audio decoding

Backing-track import decodes WAV and MP3 with the Symphonia crates, licensed
under the Mozilla Public License 2.0 and used unmodified. The licence text,
locked versions and source location are in
[`licenses/symphonia`](licenses/symphonia). Resampling (`rubato`) and loudness
measurement (`ebur128`) are MIT-licensed.

## Native Oxidal effects

Oxidal Hold and Oxidal Swell are original project components under the
repository's AGPL-3.0-only licence. Their licence text, notice and algorithm
references are kept with their source and copied into the LV2 bundles:

- [`native/hold`](native/hold)
- [`native/swell`](native/swell)

The [Rust Pitch core](crates/oxidal-pitch-core/NOTICE) ports the MIT TONE3000 pitch algorithm. The [LV2 adapter](crates/oxidal-pitch/NOTICE) retains the PiPedal adapter credit. Both ship under AGPLv3 with MIT notices. They have no JUCE dependency.

## Other native and model code

The project-owned NAM implementation was developed against the pinned
NeuralAmpModelerCore source and retains its upstream MIT notice:

- [`crates/oxidal-nam/NOTICE`](crates/oxidal-nam/NOTICE)

## LittleFly LV2 bundle

Oxidal bundles the DSP-only LittleFly LV2 plugin from
[brummer10/LittleFly.lv2](https://github.com/brummer10/LittleFly.lv2), pinned at
`d1d30aeb97de2134e44101eee89ab3f5697fb74f`. Its upstream 0BSD licence is kept
in [`thirdparty/lv2/littlefly/LICENSE`](thirdparty/lv2/littlefly/LICENSE). The
optional X11 UI is not included in the appliance bundle; the LV2 DSP binary and
its upstream Turtle metadata are unchanged.

Rust, JavaScript and system dependencies retain their own licences. The locked
dependency checks and release process must remain green before distribution.
Each Linux build collects the licence texts of the Rust, JavaScript, C and C++
code inside it. They are installed in `/opt/oxidal/licenses/dependencies`.

## Optional Debian effect packs

The appliance can install ten fixed Debian packages from **Settings → Effects**.
They are not vendored or relicensed by Oxidal. The running device reads the
exact package copyright document from `/usr/share/doc/<package>/copyright` and
links it from the effect details when available. A package may contain files
under several licences.

Project sites, package names and host qualification counts are listed in the
[LV2 plugin catalogue](docs/lv2-plugins.md#optional-linux-effect-collections).

## Presets and audio assets

Oxidal does not distribute TONE3000 presets, NAM captures, impulse responses or
provider downloads. Users are responsible for the rights to assets they import.
Project-authored binary parser fixtures under
[`crates/oxidal-presets/tests/fixtures`](crates/oxidal-presets/tests/fixtures) contain
no model weights, audio or playable tone.

Local preset import and TONE3000 catalog access are separate features. Catalog
access is governed by the [TONE3000 API terms](https://www.tone3000.com/api/terms),
including requirements for attribution, authenticated delivery and commercial use.

TONE3000, JUCE, NAM and other names belong to their respective owners. Inclusion of
an integration or notice does not imply endorsement or affiliation.

## audiocn components

The Storybook studies use components such as the knob, fader, meter and waveform in
`packages/ui/src/focus/audiocn/`, copied with their helpers from [audiocn](https://github.com/audiocn/ui) at `92aabca`, under the
MIT licence in that folder. The product app includes the knob, the level meter and their helpers.

## Logos on the About page

`apps/web/public/brand/credits/` holds other projects' logos, shown only to
credit and link to them. They remain the property of their owners and are not
covered by Oxidal's licence.

| File               | Project            | Source                                                                                           |
| ------------------ | ------------------ | ------------------------------------------------------------------------------------------------ |
| `rust.svg`         | Rust               | [rust-lang.org logo](https://www.rust-lang.org/logos/rust-logo-blk.svg)                          |
| `tone3000.svg`     | TONE3000           | Wordmark in TONE3000's own [plugin repository](https://github.com/tone-3000/tone3000-plugin)     |
| `nam.png`          | Neural Amp Modeler | Site icon of [neuralampmodeler.com](https://www.neuralampmodeler.com), resized to 128 px         |
| `agenticflowx.svg` | AgenticFlowX       | `assets/agenticflow_icon_minimal.svg` in [AgenticFlowX/afx](https://github.com/AgenticFlowX/afx) |
