// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use oxidal_presets::{Framing, inspect, layout};
const CURRENT: &[u8] = include_bytes!("fixtures/authored-current.t3kpreset");
const LEGACY: &[u8] = include_bytes!("fixtures/authored-legacy.t3kpreset");
#[test]
fn embedded_identity_uses_exact_blob_bytes_across_both_framings() {
    use sha2::{Digest, Sha256};
    let expected = format!("{:x}", Sha256::digest([0, 1, 127, 128, 255]));
    for bytes in [CURRENT, LEGACY] {
        let digests = oxidal_presets::embedded_digests(bytes).unwrap();
        assert_eq!(digests, [expected.clone()].into());
        assert!(oxidal_presets::embedded_digests(&bytes[..bytes.len() - 1]).is_err());
    }
}
#[test]
fn independent_juce_fixtures_decode_and_keep_distinct_originals() {
    let current = inspect(CURRENT).unwrap();
    let legacy = inspect(LEGACY).unwrap();
    assert_eq!(current.name, "Fixture – Δ");
    assert_eq!(current.name, legacy.name);
    assert_eq!(current.source_id, legacy.source_id);
    assert_ne!(current.sha256, legacy.sha256);
    assert_eq!(current.framing, Framing::Current);
    assert_eq!(legacy.framing, Framing::Legacy);
    assert_eq!(current.embedded_bytes, 5);
    assert!(!current.playback_available);
}
#[test]
fn every_truncation_and_trailing_byte_is_rejected() {
    for original in [CURRENT, LEGACY] {
        for length in 0..original.len() {
            assert!(inspect(&original[..length]).is_err(), "length {length}");
        }
        let mut extra = original.to_vec();
        extra.push(0);
        assert!(inspect(&extra).is_err());
    }
}
#[test]
fn inconsistent_identity_future_schema_and_invalid_counts_fail_closed() {
    let mut mismatch = CURRENT.to_vec();
    let id = b"oxidal-native-framing-fixture";
    let offset = mismatch.windows(id.len()).position(|w| w == id).unwrap();
    mismatch[offset] = b'x';
    assert!(inspect(&mismatch).is_err());
    let mut future = LEGACY.to_vec();
    let key = b"schemaVersion\0";
    let offset = future.windows(key.len()).position(|w| w == key).unwrap() + key.len();
    // compressed value length (two bytes), integer tag, int32 little-endian
    future[offset + 3] = 2;
    assert!(inspect(&future).is_err());
    for invalid in [0u32, 65537, u32::MAX] {
        let mut bytes = CURRENT.to_vec();
        bytes[4..8].copy_from_slice(&invalid.to_le_bytes());
        assert!(inspect(&bytes).is_err());
    }
    let mut count = LEGACY.to_vec();
    let offset = 4 + b"T3KPreset\0".len();
    count[offset] = 0x81;
    assert!(inspect(&count).is_err());
}
#[test]
fn non_finite_numbers_and_malformed_utf8_are_rejected() {
    let mut invalid = LEGACY.to_vec();
    let key = b"futureDouble\0";
    let pos = invalid.windows(key.len()).position(|w| w == key).unwrap() + key.len() + 3;
    invalid[pos..pos + 8].copy_from_slice(&f64::NAN.to_le_bytes());
    assert!(inspect(&invalid).is_err());
    let mut invalid = LEGACY.to_vec();
    invalid[4] = 0xff;
    assert!(inspect(&invalid).is_err());
}
#[test]
fn adversarial_mutations_do_not_panic() {
    // Deterministic mutation corpus supplements the independently authored golden files.
    for index in 0..CURRENT.len() {
        for value in [0, 0x7f, 0x80, 0xff] {
            let mut bytes = CURRENT.to_vec();
            bytes[index] = value;
            let _ = inspect(&bytes);
        }
    }
}

#[test]
fn nesting_and_aggregate_budgets_are_enforced() {
    // A structurally valid chain of one-child trees, beyond the admission depth.
    let mut nested = b"T3KB".to_vec();
    for _ in 0..66 {
        nested.extend_from_slice(b"Node\0\0\x01\x01");
    }
    nested.extend_from_slice(b"Leaf\0\0\0");
    assert_eq!(
        inspect(&nested).unwrap_err().to_string(),
        "Native nesting limit exceeded"
    );
    // 65,536 leaf children plus the root exceed the aggregate node/value budget.
    let mut wide = b"T3KBRoot\0\0\x03\x00\x00\x01".to_vec();
    for _ in 0..65536 {
        wide.extend_from_slice(b"Leaf\0\0\0");
    }
    assert_eq!(
        inspect(&wide).unwrap_err().to_string(),
        "Native structure limit exceeded"
    );
    let duplicate = b"T3KBRoot\0\x01\x02key\0\0key\0\0\0";
    assert_eq!(
        inspect(duplicate).unwrap_err().to_string(),
        "Invalid or duplicate native property"
    );
}

#[test]
#[ignore = "requires separately obtained pinned upstream factory assets; see fixtures/README.md"]
fn pinned_external_factory_corpus() {
    use oxidal_presets::Store;
    use std::{fs, path::PathBuf};
    let root = PathBuf::from(
        std::env::var_os("OXIDAL_TONE3000_FACTORY_DIR").expect("set OXIDAL_TONE3000_FACTORY_DIR"),
    );
    let expected = oxidal_presets::TONE3000_FACTORY_PRESETS;
    let storage =
        std::env::temp_dir().join(format!("oxidal-factory-corpus-{}", std::process::id()));
    fs::create_dir(&storage).unwrap();
    let mut store = Store::new(storage.clone());
    for (name, digest) in expected {
        let original = fs::read(root.join(format!("{name}.t3kpreset"))).unwrap();
        let info = store
            .import(&original)
            .unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(info.sha256, digest, "{name}: source pin changed");
        assert_eq!(info.name, name);
        assert!(info.parameter_count > 0 && info.block_count > 0 && info.embedded_bytes > 0);
        assert!(!info.playback_available);
        assert!(info.factory, "{name}: not recognised as a factory preset");
        assert_eq!(store.original(digest).unwrap(), original);
        // Insertion slots are left out, so the layout has fewer blocks than the count.
        let blocks = layout(&original).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert!(!blocks.is_empty() && blocks.len() < info.block_count as usize);
        eprintln!(
            "{name}: {} parameters, {} blocks ({} models), {} embedded bytes",
            info.parameter_count,
            info.block_count,
            blocks.len(),
            info.embedded_bytes
        );
    }
    assert_eq!(
        Store::new(storage.clone()).list().unwrap().presets.len(),
        expected.len()
    );
    fs::remove_dir_all(storage).unwrap();
}

#[test]
fn development_seed_preserves_originals_and_rejects_partial_invalid_inputs() {
    use std::{fs, process::Command};
    let root = std::env::temp_dir().join(format!("oxidal-seed-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(root.join("source")).unwrap();
    fs::write(root.join("source/first.t3kpreset"), CURRENT).unwrap();
    fs::write(root.join("source/broken.t3kpreset"), b"bad").unwrap();
    let run = || {
        Command::new(env!("CARGO_BIN_EXE_oxidal-preset-seed"))
            .arg("--development-only")
            .arg(root.join("source"))
            .arg(root.join("output"))
            .output()
            .unwrap()
    };
    assert!(!run().status.success());
    assert!(!root.join("output").exists());
    fs::remove_file(root.join("source/broken.t3kpreset")).unwrap();
    assert!(run().status.success());
    let id = inspect(CURRENT).unwrap().sha256;
    assert_eq!(
        fs::read(root.join(format!("output/presets/{id}.t3kpreset"))).unwrap(),
        CURRENT
    );
    let manifest: serde_json::Value =
        serde_json::from_slice(&fs::read(root.join("output/development-presets.json")).unwrap())
            .unwrap();
    assert_eq!(manifest["development_only"], true);
    assert_eq!(manifest["redistribution_reviewed"], false);
    assert!(!run().status.success());
    fs::remove_dir_all(root).unwrap();
}

/// Minimal JUCE ValueTree encoder for project-made snapshots. It writes no
/// model weights and copies no TONE3000 preset.
mod routing {
    use oxidal_presets::{artwork, inspect};

    fn count(out: &mut Vec<u8>, value: usize) {
        let bytes = (value as u32).to_le_bytes();
        let width = bytes.iter().rposition(|b| *b != 0).map_or(0, |i| i + 1);
        out.push(width as u8);
        out.extend_from_slice(&bytes[..width]);
    }
    fn text(value: &str) -> Vec<u8> {
        let mut out = vec![5];
        out.extend_from_slice(value.as_bytes());
        out.push(0);
        out
    }
    fn tree(kind: &str, properties: Vec<(&str, Vec<u8>)>, children: Vec<Vec<u8>>) -> Vec<u8> {
        let mut out = kind.as_bytes().to_vec();
        out.push(0);
        count(&mut out, properties.len());
        for (name, value) in properties {
            out.extend_from_slice(name.as_bytes());
            out.push(0);
            count(&mut out, value.len());
            out.extend(value);
        }
        count(&mut out, children.len());
        for child in children {
            out.extend(child);
        }
        out
    }
    fn lane(kind: &str, ids: &[&str]) -> Vec<u8> {
        let blocks = ids
            .iter()
            .map(|id| tree("ChainBlock", vec![("id", text(id))], vec![]))
            .collect();
        tree(kind, vec![], blocks)
    }
    fn preset(snapshot_properties: Vec<(&str, Vec<u8>)>, lanes: Vec<Vec<u8>>) -> Vec<u8> {
        let body = tree(
            "T3KPreset",
            vec![
                ("schemaVersion", vec![1, 1, 0, 0, 0]),
                ("id", text("oxidal-routing-fixture")),
                ("name", text("Routing fixture")),
            ],
            vec![
                tree("ChainSnapshot", snapshot_properties, lanes),
                tree("Params", vec![], vec![]),
            ],
        );
        let mut bytes = b"T3KB".to_vec();
        bytes.extend(body);
        bytes
    }
    const TRUE: [u8; 1] = [2];
    const UNKNOWN: &str =
        "This preset uses a TONE3000 routing that this version of Oxidal cannot play yet.";

    #[test]
    fn left_and_right_lanes_open_with_every_block_counted() {
        let bytes = preset(
            vec![("branchSide", text("left"))],
            vec![
                lane("ChainBlocks", &["amp", "cab"]),
                lane("RightChainBlocks", &["verb"]),
            ],
        );
        assert_eq!(inspect(&bytes).unwrap().block_count, 3);
        assert_eq!(artwork(&bytes).unwrap().len(), 3);
    }

    #[test]
    fn blocks_before_the_split_and_after_the_merge_are_counted_and_checked() {
        let bytes = preset(
            vec![("branched", TRUE.to_vec()), ("merged", TRUE.to_vec())],
            vec![
                lane("HeadChainBlocks", &["drive"]),
                lane("ChainBlocks", &["amp"]),
                lane("RightChainBlocks", &["amp-right"]),
                lane("TailChainBlocks", &["verb", "delay"]),
            ],
        );
        assert_eq!(inspect(&bytes).unwrap().block_count, 5);
        let artwork = artwork(&bytes).unwrap();
        let ids: Vec<_> = artwork.iter().map(|a| a.block_id.as_str()).collect();
        assert_eq!(ids, ["drive", "amp", "amp-right", "verb", "delay"]);
    }

    #[test]
    fn a_block_id_repeated_across_lanes_is_refused() {
        let bytes = preset(
            vec![("branched", TRUE.to_vec())],
            vec![
                lane("HeadChainBlocks", &["amp"]),
                lane("ChainBlocks", &["amp"]),
            ],
        );
        assert_eq!(
            inspect(&bytes).unwrap_err().to_string(),
            "Invalid or duplicate block id"
        );
    }

    #[test]
    fn a_shared_lane_stored_twice_is_refused() {
        let bytes = preset(
            vec![],
            vec![
                lane("ChainBlocks", &["amp"]),
                lane("TailChainBlocks", &["verb"]),
                lane("TailChainBlocks", &["delay"]),
            ],
        );
        assert!(inspect(&bytes).is_err());
    }

    #[test]
    fn a_lane_oxidal_does_not_know_is_refused_even_when_empty() {
        let bytes = preset(
            vec![],
            vec![lane("ChainBlocks", &["amp"]), lane("SideChainBlocks", &[])],
        );
        assert_eq!(inspect(&bytes).unwrap_err().to_string(), UNKNOWN);
        assert_eq!(artwork(&bytes).unwrap_err().to_string(), UNKNOWN);
    }

    #[test]
    fn snapshot_lane_names_follow_signal_order() {
        assert_eq!(
            oxidal_presets::SNAPSHOT_LANES,
            [
                "HeadChainBlocks",
                "ChainBlocks",
                "RightChainBlocks",
                "TailChainBlocks"
            ]
        );
    }
}

#[test]
fn layout_lists_model_blocks_in_order_without_insertion_slots() {
    let current = layout(CURRENT).unwrap();
    // The same chain in both framings, and never an empty insertion slot.
    assert_eq!(current, layout(LEGACY).unwrap());
    let info = inspect(CURRENT).unwrap();
    assert!(current.len() <= info.block_count as usize);
    let mut ids = std::collections::BTreeSet::new();
    for block in &current {
        assert!(!block.id.is_empty());
        assert!(ids.insert(block.id.clone()), "duplicate block id");
        assert!(["head", "left", "right", "tail"].contains(&block.lane.as_str()));
        assert_ne!(block.kind, "insert");
    }
    // A damaged file has no layout.
    assert!(layout(&CURRENT[..CURRENT.len() - 1]).is_err());
    assert!(layout(b"not a preset").is_err());
}
