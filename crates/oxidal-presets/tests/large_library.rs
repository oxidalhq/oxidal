// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! A library grows until the card is full: no count refuses a save or a list.
//! @see docs/library.md
use oxidal_presets::{GraphPreset, GraphStore};
use std::time::Instant;

#[test]
fn more_presets_than_any_former_limit_are_saved_and_listed() {
    let root = std::env::temp_dir().join(format!("oxidal-large-{}", std::process::id()));
    let store = GraphStore::new(root.clone());
    const COUNT: usize = 300;
    let started = Instant::now();
    for n in 0..COUNT {
        let preset: GraphPreset = serde_json::from_value(serde_json::json!({
            "version": 1, "name": format!("Preset {n:05}"), "sample_rate": 48000,
            "rig": {
                "nodes": [
                    {"id": "in", "kind": "input", "level": 1.0},
                    {"id": "out", "kind": "output", "level": 1.0}
                ],
                "edges": [{"from": "in", "to": "out"}]
            },
            "bindings": [],
            "recall": {"values": [], "bypassed": false, "mappings": {"version": 1, "mappings": []}}
        }))
        .unwrap();
        store.save(preset).unwrap();
    }
    let saved = started.elapsed();
    let list = store.list().unwrap();
    eprintln!(
        "saved in {saved:?}, listed in {:?}",
        started.elapsed() - saved
    );
    assert_eq!(list.len(), COUNT);
    assert_eq!(list[COUNT - 1].preset.name, "Preset 00299");
    std::fs::remove_dir_all(root).unwrap();
}
