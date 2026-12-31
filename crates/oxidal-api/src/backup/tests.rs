// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! A backup made on one unit and loaded on another, compared by content.
use super::{
    check::{Checked, RestoreItem, Watch, check},
    contents::{Kind, Layout},
    join::{self, Files, recover},
    save::tests::{save, unit},
    tar::{self, tests::Temporary},
};
use crate::media;
use oxidal_presets::{ModelStore, Store};
use serde_json::json;
use std::{
    collections::BTreeMap,
    fs::{self, File},
    path::Path,
    sync::atomic::Ordering,
};

const PRESET: &[u8] =
    include_bytes!("../../../oxidal-presets/tests/fixtures/authored-current.t3kpreset");
const TRACK: &str = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const NAM: &[u8] = br#"{"architecture":"Linear","weights":[1]}"#;

fn write(path: &Path, bytes: &[u8]) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, bytes).unwrap();
}

/// One preset, one capture, one recording, a boost and private files.
fn fill(layout: &Layout) -> String {
    let presets = &layout.presets;
    let preset = Store::new(presets.clone()).import(PRESET).unwrap().sha256;
    ModelStore::new(presets.join("audition-models"))
        .stage_local("Amp.nam", NAM)
        .unwrap();
    let boosts = json!({"boosts":{(format!("tone3000:original:{preset}")):3.0}});
    write(&presets.join("boosts.json"), boosts.to_string().as_bytes());
    write(&presets.join("assistants.json"), b"PRIVATE");
    write(&presets.join("tempo.json"), b"{\"bpm\":77}");
    let track = layout.media.as_ref().unwrap().join("assets").join(TRACK);
    write(&track.join("play-48000.f32"), &[1, 2, 3, 4]);
    let manifest = json!({
        "schema":1, "id":TRACK, "kind":"backing", "title":"Backing",
        "created_at":"2026-01-01T00:00:00Z",
        "renders":[{"file":"play-48000.f32","rate":48000,"channels":1,"frames":1,
            "sha256":"0".repeat(64)}]
    });
    write(
        &track.join("manifest.json"),
        manifest.to_string().as_bytes(),
    );
    preset
}

/// Every file a backup would hold, with its content.
fn contents(layout: &Layout) -> BTreeMap<String, Vec<u8>> {
    layout
        .files(true)
        .unwrap()
        .into_iter()
        .map(|(name, path, _)| (name, fs::read(path).unwrap()))
        .collect()
}

fn receive(layout: &Layout, bytes: &[u8]) -> Result<Checked, String> {
    write(&layout.received(), bytes);
    let files = Files::read(&layout.presets);
    let store = media::Store::open(layout.media.as_ref().unwrap()).unwrap();
    check(layout, &files.unit(Some(&store)), &Watch::default())
}

fn finish(layout: &Layout, checked: &Checked) {
    join::commit(layout, &checked.journal).unwrap();
    let files = Files::read(&layout.presets);
    let store = media::Store::open(layout.media.as_ref().unwrap()).unwrap();
    join::finish(layout, &files.unit(Some(&store)), &checked.journal).unwrap();
}

fn config(root: &Temporary) -> crate::Config {
    crate::Config {
        debug_socket: None,
        device_socket: None,
        graph_worker: None,
        rig_worker: None,
        audio_worker: None,
        native_worker: None,
        shutdown: None,
        simulator: true,
        mapping_path: root.0.join("mappings.json"),
        preset_dir: root.0.join("presets"),
        media_dir: Some(root.0.join("media")),
        ui_dir: root.0.join("ui"),
    }
}

/// Rewrites a saved backup with one file changed.
fn rewrite(bytes: &[u8], change: impl Fn(&str, Vec<u8>) -> Option<Vec<u8>>) -> Vec<u8> {
    let root = Temporary::new("rewrite");
    let path = root.0.join("a.tar");
    fs::write(&path, bytes).unwrap();
    let mut out = Vec::new();
    for entry in tar::entries(&mut File::open(&path).unwrap()).unwrap() {
        let start = entry.offset as usize;
        let old = bytes[start..start + entry.size as usize].to_vec();
        let Some(new) = change(&entry.name, old) else {
            continue;
        };
        out.extend(tar::header(&entry.name, new.len() as u64));
        let padding = tar::padding(new.len() as u64);
        out.extend(new);
        out.resize(out.len() + padding, 0);
    }
    out.extend(tar::END);
    out
}

#[test]
fn an_empty_unit_ends_up_with_the_same_files() {
    let (old, new) = (Temporary::new("old"), Temporary::new("new"));
    let (from, to) = (unit(&old), unit(&new));
    fill(&from);
    let checked = receive(&to, &save(&from, None, true)).unwrap();
    assert!(
        contents(&to).is_empty(),
        "nothing changes before the player agrees"
    );
    let added = |item| {
        let line = checked.review.items.iter().find(|line| line.item == item);
        line.map(|line| (line.add, line.here))
    };
    assert_eq!(added(RestoreItem::Presets), Some((1, 0)));
    assert_eq!(added(RestoreItem::Captures), Some((1, 0)));
    assert_eq!(added(RestoreItem::Recordings), Some((1, 0)));
    assert_eq!(checked.review.problem_count, 0);
    finish(&to, &checked);
    let (mut expected, mut found) = (contents(&from), contents(&to));
    // Saved for the record, but the unit it is loaded on keeps its own tempo.
    assert!(expected.remove("presets/tempo.json").is_some());
    let boosts = "presets/boosts.json";
    let value = |bytes: Vec<u8>| serde_json::from_slice::<serde_json::Value>(&bytes).unwrap();
    assert_eq!(
        value(expected.remove(boosts).unwrap()),
        value(found.remove(boosts).unwrap())
    );
    assert_eq!(expected, found);
    assert!(!to.presets.join("assistants.json").exists());
    assert!(!to.presets.join(super::contents::WORK).exists());
}

#[test]
fn loading_twice_adds_nothing_and_keeps_what_the_player_changed() {
    let (old, new) = (Temporary::new("twice-old"), Temporary::new("twice-new"));
    let (from, to) = (unit(&old), unit(&new));
    let preset = fill(&from);
    let backup = save(&from, None, true);
    finish(&to, &receive(&to, &backup).unwrap());
    let own = json!({"boosts":{(format!("tone3000:original:{preset}")):-2.0}}).to_string();
    write(&to.presets.join("boosts.json"), own.as_bytes());
    let before = contents(&to);
    let checked = receive(&to, &backup).unwrap();
    assert!(!checked.review.changes());
    assert_eq!(checked.review.add_bytes, 0);
    assert!(checked.review.settings.iter().any(|line| line.kept == 1));
    finish(&to, &checked);
    assert_eq!(before, contents(&to));
}

#[test]
fn start_up_finishes_a_load_that_was_interrupted_at_any_step() {
    let old = Temporary::new("cut-old");
    let from = unit(&old);
    fill(&from);
    let backup = save(&from, None, true);
    let whole = Temporary::new("cut-whole");
    let to = unit(&whole);
    finish(&to, &receive(&to, &backup).unwrap());
    let expected = contents(&to);
    // Moved nothing, one item, two items, all three.
    for moved in 0..=3 {
        let new = Temporary::new("cut-new");
        let to = unit(&new);
        let checked = receive(&to, &backup).unwrap();
        join::commit(&to, &checked.journal).unwrap();
        join::move_first(&to, &checked.journal, moved);
        recover(&config(&new)).unwrap();
        assert_eq!(expected, contents(&to), "after {moved} items");
        assert!(!to.journal().exists());
        recover(&config(&new)).unwrap();
        assert_eq!(expected, contents(&to), "a second start changes nothing");
    }
}

#[test]
fn start_up_removes_a_load_nobody_confirmed() {
    let (old, new) = (Temporary::new("drop-old"), Temporary::new("drop-new"));
    let (from, to) = (unit(&old), unit(&new));
    fill(&from);
    receive(&to, &save(&from, None, true)).unwrap();
    assert!(to.staged_presets().exists());
    recover(&config(&new)).unwrap();
    assert!(contents(&to).is_empty());
    for folder in to.work_folders() {
        assert!(!folder.exists());
    }
}

#[test]
fn damaged_cut_and_newer_backups_change_nothing() {
    let (old, new) = (Temporary::new("bad-old"), Temporary::new("bad-new"));
    let (from, to) = (unit(&old), unit(&new));
    fill(&from);
    let good = save(&from, None, true);
    let one_byte = rewrite(&good, |name, mut bytes| {
        if name.ends_with("play-48000.f32") {
            bytes[0] ^= 1;
        }
        Some(bytes)
    });
    let missing = rewrite(&good, |name, bytes| {
        (!name.ends_with("play-48000.f32")).then_some(bytes)
    });
    let no_list = rewrite(&good, |name, bytes| {
        (name != "checksums.json").then_some(bytes)
    });
    let newer = rewrite(&good, |name, bytes| {
        Some(if name == "manifest.json" {
            br#"{"format":3,"content":"Oxidal library backup"}"#.to_vec()
        } else {
            bytes
        })
    });
    for (bytes, reason) in [
        (one_byte, "damaged"),
        (missing, "damaged"),
        (no_list, "cut short"),
        (newer, "newer Oxidal"),
        (good[..good.len() / 2].to_vec(), "cut short"),
        (vec![1; 4096], "not an Oxidal backup"),
    ] {
        let error = receive(&to, &bytes).unwrap_err();
        assert!(error.contains(reason), "{error}");
        join::clear(&to).unwrap();
        assert!(contents(&to).is_empty());
    }
}

#[test]
fn a_backup_from_before_checksums_still_loads() {
    let (old, new) = (Temporary::new("one-old"), Temporary::new("one-new"));
    let (from, to) = (unit(&old), unit(&new));
    fill(&from);
    let first = rewrite(&save(&from, None, false), |name, bytes| match name {
        "checksums.json" => None,
        "manifest.json" => Some(
            br#"{"format":1,"content":"Oxidal library backup","excludes":["accounts"]}"#.to_vec(),
        ),
        _ => Some(bytes),
    });
    let checked = receive(&to, &first).unwrap();
    assert!(!checked.review.recordings);
    finish(&to, &checked);
    let list = Store::new(to.presets.clone()).list().unwrap();
    assert_eq!(list.presets.len(), 1);
}

#[test]
fn an_item_that_does_not_match_its_name_is_left_out_by_name() {
    let (old, new) = (Temporary::new("item-old"), Temporary::new("item-new"));
    let (from, to) = (unit(&old), unit(&new));
    let preset = fill(&from);
    // The unit itself held a broken file, so its checksum is right.
    write(&from.presets.join(format!("{preset}.t3kpreset")), b"broken");
    let checked = receive(&to, &save(&from, None, true)).unwrap();
    assert_eq!(checked.review.problem_count, 1);
    assert!(checked.review.problems[0].name.contains(&preset));
    finish(&to, &checked);
    assert!(!to.presets.join(format!("{preset}.t3kpreset")).exists());
    assert!(to.media.unwrap().join("assets").join(TRACK).exists());
}

#[test]
fn a_changed_journal_cannot_move_other_files() {
    for name in ["presets/assistants.json", "../outside", "presets/.restore"] {
        let root = Temporary::new("journal");
        let to = unit(&root);
        let journal = join::Journal::new(vec![(Kind::Picture, name.into())], Default::default());
        fs::create_dir_all(to.journal().parent().unwrap()).unwrap();
        join::commit(&to, &journal).unwrap();
        assert!(recover(&config(&root)).is_err(), "{name}");
    }
}

#[test]
fn a_cancelled_check_stops() {
    let (old, new) = (Temporary::new("stop-old"), Temporary::new("stop-new"));
    let (from, to) = (unit(&old), unit(&new));
    fill(&from);
    write(&to.received(), &save(&from, None, true));
    let watch = Watch::default();
    watch.stop.store(true, Ordering::Relaxed);
    let files = Files::read(&to.presets);
    assert_eq!(
        check(&to, &files.unit(None), &watch).unwrap_err(),
        "Cancelled"
    );
}
