# Oxidal Filter

Oxidal Filter removes low rumble and harsh highs in one block. It has a low cut and a high cut, each with its own slope.

| Control        | Range            | What it does                                                     |
| -------------- | ---------------- | ---------------------------------------------------------------- |
| Low cut        | 20 Hz to 2 kHz   | Removes what is below this frequency. Off at 20 Hz               |
| Low cut slope  | 6, 12, 24 dB/oct | Gentle, normal or steep                                          |
| High cut       | 40 Hz to 20 kHz  | Removes what is above this frequency. Off at 20 kHz              |
| High cut slope | 6, 12, 24 dB/oct | Gentle, normal or steep                                          |
| Resonance      | 0 to 100%        | Lifts the sound at each corner by up to 12 dB. No effect at 6 dB |
| Level          | −12 to +12 dB    | Output level                                                     |

Moving a control, changing scene, switching a cut on or off and changing its slope all glide without clicks. With both cuts off and Level at 0 the signal is unchanged.

- **Bundle:** `oxidal-filter.lv2`; binary `oxidal_filter.so`; no added latency.
- **URIs:** `urn:oxidal:plugin:filter#mono` and `#stereo`.
- **Source:** `crates/oxidal-filter`; original code and no third-party DSP.
- **References:** [`crates/oxidal-filter/REFERENCES.md`](../crates/oxidal-filter/REFERENCES.md).

```sh
cargo test -p oxidal-filter
cargo run --release -p oxidal-filter --example filter_bench
```
