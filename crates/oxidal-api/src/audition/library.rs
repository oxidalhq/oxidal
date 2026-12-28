// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Compare saved versions without loading them into the playing rig.
//! @see docs/presets/format.md
use crate::Shared;
use oxidal_presets::{
    Bundle, BundleStore, CatalogStore,
    LibraryKind::Rig,
    LibraryReference, ModelStore,
    manifest::{Manifest, SCENES_INNER_BYPASS_EXTENSION, SCENES_NATIVE_EXTENSION, Scene},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, path::Path};

const AUTHOR: &str = "urn:oxidal:authoring";
const BUSY: &str = "The library is busy. Try again when it finishes.";

fn reason(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn visible(catalog: &CatalogStore, revision: &str) -> Result<bool, String> {
    Ok(catalog.visible(Rig, revision).map_err(reason)?
        && !catalog.is_superseded(Rig, revision).map_err(reason)?
        && catalog
            .working_source(Rig, revision)
            .map_err(reason)?
            .is_none())
}

fn revision(sound: &Value) -> Result<&str, String> {
    sound["revision"]
        .as_str()
        .ok_or_else(|| "Choose a saved preset.".into())
}

fn still_saved(root: &Path, sound: &Value) -> Result<bool, String> {
    let id = revision(sound)?;
    let catalog = CatalogStore::open(root.into()).map_err(reason)?;
    let first = catalog.logical_source(Rig, id).map_err(reason)?;
    if sound["family"].as_str().is_some_and(|f| f != first) {
        return Ok(false);
    }
    let view = catalog.versions(Rig, &first).map_err(reason)?;
    let default = view.content(&view.preset.default_version).map_err(reason)?;
    if !visible(&catalog, default)?
        || !view.preset.versions.iter().any(|v| {
            v.content == id
                && sound["version"]
                    .as_str()
                    .is_none_or(|version| v.id == version)
        })
    {
        return Ok(false);
    }
    let store = BundleStore::new(root.join("bundles"));
    let Ok(m) = store.manifest(id) else {
        return Ok(false);
    };
    Ok(!draft(&m) && selected(&m, sound).is_ok())
}

/// A different named version may change without invalidating this one.
pub(super) fn current(shared: &Shared, sound: &Value) -> Result<bool, String> {
    still_saved(&shared.config.preset_dir, sound)
}

fn draft(m: &Manifest) -> bool {
    m.extensions.get(AUTHOR).and_then(|a| a.get("draft")) == Some(&Value::Bool(true))
}

fn sound_index(root: &Path) -> Result<Vec<Value>, String> {
    let store = BundleStore::new(root.join("bundles"));
    let catalog = CatalogStore::open(root.into()).map_err(reason)?;
    let mut sounds = Vec::new();
    for id in store.list().map_err(reason)? {
        if !visible(&catalog, &id)? {
            continue;
        }
        let family = catalog.logical_source(Rig, &id).map_err(reason)?;
        let view = catalog.versions(Rig, &family).map_err(reason)?;
        if view.content(&view.preset.default_version).map_err(reason)? != id {
            continue;
        }
        let base = store.manifest(&id).map_err(reason)?;
        if draft(&base) {
            continue;
        }
        let name = catalog.label(Rig, &id, &base.name).map_err(reason)?;
        for version in &view.preset.versions {
            let saved;
            let m = if version.content == id {
                &base
            } else {
                saved = store.manifest(&version.content).map_err(reason)?;
                &saved
            };
            if draft(m) {
                continue;
            }
            let mut row = json!({"family":family,"version":version.id,
                "version_name":version.name,"default":version.id == view.preset.default_version,
                "revision":version.content,"name":name});
            sounds.push(row.clone());
            if let Some(set) = m.playback_scenes().map_err(reason)? {
                for scene in set.scenes {
                    row["scene"] = scene.id.into();
                    row["scene_name"] = scene.name.into();
                    sounds.push(row.clone());
                }
            }
        }
    }
    sounds.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    Ok(sounds)
}

fn models(root: &Path) -> Result<Vec<Value>, String> {
    let store = ModelStore::new(root.join("audition-models"));
    let mut gear = Vec::new();
    // These are the app's prepared capture files, distinct from their
    // downloaded models. Index declarations only. Preparation verifies bytes.
    for id in crate::provider::voice::capture_ids(root) {
        if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
            continue;
        }
        let path = root.join("owned").join(&id).join("metadata.json");
        if !path
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= 16384)
        {
            continue;
        }
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        let Ok(info) = serde_json::from_slice::<oxidal_presets::OwnedPreset>(&bytes) else {
            continue;
        };
        if info.id == id && info.preset.sha256 == id {
            gear.push(
                json!({"id":id,"kind":"capture","name":info.preset.name,"sha256":id,
                "source_sha256":info.source_sha256}),
            );
        }
    }
    let mut cursor = None;
    loop {
        let (page, next) = store.page(cursor.as_deref(), true).map_err(reason)?;
        for (id, asset) in page {
            let kind = asset.tone["gear"]
                .as_str()
                .filter(|s| !s.is_empty())
                .unwrap_or(&asset.format);
            let cabinet = match kind {
                "amp" => Some("required"),
                "full-rig" | "amp-cab" => Some("included"),
                "cab" => Some("cabinet"),
                _ => None,
            };
            gear.push(
                json!({"id":id,"kind":kind,"name":asset.name,"title":asset.title,
                "format":asset.format,"tone_id":asset.tone_id,"model_id":asset.model_id,
                "cabinet":cabinet,"sha256":asset.sha256}),
            );
        }
        if next.is_none() {
            break;
        }
        cursor = next;
    }
    Ok(gear)
}

/// Call on a blocking worker. Discovery runs once when opening the picker.
/// Polling a comparison only checks the versions the player actually chose.
pub(super) fn catalogue(shared: &Shared) -> Result<Value, String> {
    let rate = crate::midi_recall::stream(shared).map_or(48000, |s| s.input.sample_rate);
    let installed = tokio::runtime::Handle::try_current()
        .map_err(reason)?
        .block_on(crate::plugins::installed(shared, rate));
    let _access = shared.library_access.try_read().map_err(|_| BUSY)?;
    let root = &shared.config.preset_dir;
    let sounds = sound_index(root)?;
    let mut gear = models(root)?;
    let mut warnings = Vec::new();
    match installed {
        Ok(catalog) => {
            for p in catalog.plugins {
                let channels = |input: bool| {
                    p.ports
                        .iter()
                        .filter(|port| port.audio && port.input == input)
                        .count()
                };
                let controls: Vec<_> = p
                    .ports
                    .iter()
                    .filter(|port| port.control && port.input)
                    .map(|c|json!({"symbol":c.symbol,"name":c.name,"unit":c.unit,"minimum":c.minimum,
                        "maximum":c.maximum,"default":c.default,"integer":c.integer,
                        "toggled":c.toggled,"logarithmic":c.logarithmic,"scale_points":c.scale_points}))
                    .collect();
                gear.push(
                    json!({"id":p.uri,"name":p.name,"kind":"effect","category":p.category,
                    "pack":p.pack_id,"author":p.author,"unsupported":p.unsupported,
                    "inputs":channels(true),"outputs":channels(false),"controls":controls}),
                );
            }
        }
        Err((_, why)) => warnings.push(why),
    }
    Ok(json!({"sounds":sounds,"gear":gear,"sample_rate":rate,"warnings":warnings}))
}

fn selected(m: &Manifest, sound: &Value) -> Result<Option<Scene>, String> {
    let set = m.playback_scenes().map_err(reason)?;
    if !sound["scene"].is_null() {
        let id = sound["scene"].as_str().ok_or("Choose a scene by ID.")?;
        return set
            .and_then(|s| s.scenes.into_iter().find(|scene| scene.id == id))
            .map(Some)
            .ok_or_else(|| "The selected scene is no longer available.".into());
    }
    Ok(set.and_then(|s| {
        s.initial_scene
            .and_then(|id| s.scenes.into_iter().find(|scene| scene.id == id))
    }))
}

fn scene_list(m: &Manifest) -> Result<Vec<Value>, String> {
    Ok(m.playback_scenes()
        .map_err(reason)?
        .into_iter()
        .flat_map(|s| s.scenes)
        .map(|s| json!({"id":s.id,"name":s.name}))
        .collect())
}

pub(super) fn describe(shared: &Shared, sound: &Value) -> Result<Value, String> {
    let root = &shared.config.preset_dir;
    let id = revision(sound)?;
    let m = BundleStore::new(root.join("bundles"))
        .manifest(id)
        .map_err(reason)?;
    let scene = selected(&m, sound)?;
    let captures: Vec<_> = m
        .tone3000
        .instances
        .iter()
        .map(|i| {
            let sha = m
                .resources
                .iter()
                .find(|r| r.id == i.preset)
                .map(|r| &r.sha256);
            json!({"id":i.id,"profile":i.profile,"sha256":sha})
        })
        .collect();
    let effects: Vec<_> = m
        .oxidal
        .iter()
        .flat_map(|h| &h.lv2)
        .map(|p| json!({"id":p.id,"uri":p.plugin_uri,"controls":p.controls}))
        .collect();
    let gains: Vec<_> = m
        .oxidal
        .iter()
        .flat_map(|h| &h.graph.nodes)
        .filter_map(|n| {
            n.input_gains
                .as_ref()
                .map(|v| json!({"node":n.id,"values":v}))
        })
        .collect();
    let catalog = CatalogStore::open(root.clone()).map_err(reason)?;
    let first = catalog.logical_source(Rig, id).map_err(reason)?;
    let view = catalog.versions(Rig, &first).map_err(reason)?;
    let default = view.content(&view.preset.default_version).map_err(reason)?;
    let name = catalog.label(Rig, default, &m.name).map_err(reason)?;
    let version = view.preset.versions.iter().find(|v| {
        v.content == id
            && sound["version"]
                .as_str()
                .is_none_or(|version| v.id == version)
    });
    let resources: Vec<_> = m
        .resources
        .iter()
        .map(|r| json!({"id":r.id,"kind":r.kind,"sha256":r.sha256}))
        .collect();
    Ok(
        json!({"name":name,"revision":id,"scene_name":scene.as_ref().map(|s|&s.name),
        "family":first,"version":version.map(|v|&v.id),"version_name":version.map(|v|&v.name),
        "resources":resources,"scenes":scene_list(&m)?,"scene_settings":scene,"captures":captures,"effects":effects,"gains":gains}),
    )
}

/// Give the copy a stable identity even if a reply is lost after publication.
/// Different choices must not alias the same preset's MIDI or level settings.
fn copy_id(revision: &str, name: &str, scenes: &[String], request: &str) -> Result<String, String> {
    if request.is_empty() || request.len() > 256 {
        return Err("Invalid Keep request.".into());
    }
    let data = serde_json::to_vec(&("oxidal-audition", request, revision, name, scenes))
        .map_err(reason)?;
    let hash = format!("{:x}", Sha256::digest(data));
    Ok(format!(
        "{}-{}-8{}-8{}-{}",
        &hash[..8],
        &hash[8..12],
        &hash[13..16],
        &hash[17..20],
        &hash[20..32]
    ))
}

fn copy(source: &Bundle, name: &str, scenes: &[String], request: &str) -> Result<Bundle, String> {
    if name.is_empty()
        || name.len() > 120
        || name.trim() != name
        || name.chars().any(char::is_control)
    {
        return Err("Choose a name with up to 120 bytes and no surrounding spaces.".into());
    }
    let mut m = source.manifest().clone();
    if draft(&m) {
        return Err("Save the preset before keeping a copy.".into());
    }
    m.id = copy_id(source.revision(), name, scenes, request)?;
    m.name = name.into();
    // Materialize factory opening corrections before changing the origin to Mine.
    let playback = m.playback_scenes().map_err(reason)?;
    if !scenes.is_empty() || playback != m.scenes().map_err(reason)? {
        let mut set = playback.ok_or("This preset has no saved scenes.")?;
        if !scenes.is_empty() {
            let wanted: BTreeSet<_> = scenes.iter().collect();
            set.scenes.retain(|s| wanted.contains(&s.id));
            if wanted.len() != scenes.len() || set.scenes.len() != scenes.len() {
                return Err("Choose distinct scenes from the selected preset.".into());
            }
            // A partial copy must never open with the sound of a discarded scene.
            if set
                .initial_scene
                .as_ref()
                .is_none_or(|id| !wanted.contains(id))
            {
                set.initial_scene = Some(set.scenes[0].id.clone());
            }
        }
        // The opening scene field requires scenes:4 or later. Preserve v5's
        // inner bypass support and all scene data, including prepared branches.
        let key = m
            .required_extensions
            .iter_mut()
            .find(|k| k.starts_with("urn:oxidal:scenes:"))
            .ok_or("Missing scene definitions.")?;
        m.extensions.remove(key.as_str());
        if key.as_str() != SCENES_INNER_BYPASS_EXTENSION {
            *key = SCENES_NATIVE_EXTENSION.into();
        }
        let Value::Object(data) = serde_json::to_value(set).map_err(reason)? else {
            return Err("Invalid scene definitions.".into());
        };
        m.extensions.insert(key.clone(), data);
    }
    // Keep the assistant's editable recipe in sync with this copy. It must
    // never offer the discarded scenes on the next read or edit.
    if let Some(recipe) = m
        .extensions
        .get_mut("urn:oxidal:recipe:1")
        .and_then(|ext| ext.get_mut("recipe"))
        .and_then(Value::as_object_mut)
    {
        recipe.insert("name".into(), json!(name));
        if !scenes.is_empty()
            && let Some(rows) = recipe.get_mut("scenes").and_then(Value::as_array_mut)
        {
            rows.retain(|row| scenes.iter().any(|scene| row["id"] == scene.as_str()));
        }
    }
    let author = m.extensions.entry(AUTHOR.to_owned()).or_default();
    author.insert("origin".into(), json!("mine"));
    author.remove("draft");
    let resources = m
        .resources
        .iter()
        .map(|r| {
            source
                .resource(&r.id)
                .map(|bytes| (r.id.clone(), bytes.to_vec()))
                .ok_or("Missing source file.")
        })
        .collect::<Result<_, _>>()?;
    Bundle::from_parts(m.encode().map_err(reason)?, resources).map_err(reason)
}

/// Keep only publishes a new preset. No player commands, preview gain, linked
/// media, set-list membership or physical switch assignments enter the copy.
pub(super) fn keep(
    shared: &Shared,
    sound: &Value,
    name: &str,
    scenes: &[String],
    request_id: &str,
) -> Result<Value, String> {
    if let Some(why) = shared.protect.refuse(false) {
        return Err(why.into());
    }
    let _permit = shared.bundle_work.try_acquire().map_err(|_| BUSY)?;
    let _access = shared.library_access.try_read().map_err(|_| BUSY)?;
    let root = &shared.config.preset_dir;
    let store = BundleStore::new(root.join("bundles"));
    let id = revision(sound)?;
    let source = store.read(id).map_err(reason)?;
    let made = copy(&source, name, scenes, request_id)?;
    let saved = made.revision();
    let new_id = &made.manifest().id;
    let _lock = shared.presets.lock().map_err(|_| BUSY)?;
    if !still_saved(root, sound)? {
        return Err("The selected preset changed. Compare the saved version again.".into());
    }
    if let Some(why) = shared.protect.refuse(false) {
        return Err(why.into());
    }
    let mut warnings = Vec::new();
    if root
        .join("bundles")
        .join(saved)
        .try_exists()
        .map_err(reason)?
    {
        // A retry must not alter a copy the player has since edited or moved.
        store.read(saved).map_err(reason)?;
    } else {
        let mut catalog = CatalogStore::open(root.clone()).map_err(reason)?;
        let from = LibraryReference {
            kind: Rig,
            id: id.into(),
        };
        // Register the exclusion first. After a crash, a visible Mine copy
        // must not suddenly appear in the playing set.
        catalog.leave_out_after(Rig, saved, &from).map_err(reason)?;
        if let Err(error) = store.save(&made) {
            if !root.join("bundles").join(saved).exists() {
                let _ = catalog.forget(Rig, saved);
            }
            return Err(reason(error));
        }
        let old_id = &source.manifest().id;
        if let Err(why) = shared.boosts.copy_preset(old_id, new_id) {
            warnings.push(format!("Check the copy's boost levels. {why}"));
        }
        if let Err(why) = shared
            .calibration
            .copy_preset((old_id, id), (new_id, saved))
        {
            warnings.push(format!("Run Even out for the copy. {why}"));
        }
    }
    Ok(
        json!({"revision":saved,"id":new_id,"name":name,"scenes":scene_list(made.manifest())?,
        "warnings":warnings}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxidal_presets::{LibraryOrigin, manifest::SCENES_EXTENSION};
    use std::{fs, path::PathBuf};

    struct Library(PathBuf);
    impl Library {
        fn new() -> Self {
            let mut bytes = [0u8; 8];
            getrandom::getrandom(&mut bytes).unwrap();
            let path =
                std::env::temp_dir().join(format!("oxidal-audition-{}", u64::from_ne_bytes(bytes)));
            fs::create_dir(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for Library {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn source() -> Bundle {
        let edge = |a: &str, b: &str| json!({"from":{"node":a,"port":0},"to":{"node":b,"port":0}});
        let m = json!({
            "format":"oxidal.preset","formatVersion":1,
            "id":"68448a6d-0168-4fc8-b337-c12959165271","name":"Original",
            "tone3000":{"instances":[]},"resources":[],
            "oxidal":{"graph":{"nodes":[
                {"id":"in","kind":"input","audioInputs":0,"audioOutputs":1},
                {"id":"gain","kind":"gain","audioInputs":1,"audioOutputs":1,"inputGains":[0.8]},
                {"id":"out","kind":"output","audioInputs":1,"audioOutputs":0}],
                "edges":[edge("in","gain"),edge("gain","out")]},
                "lv2":[],"recall":{"tails":"cut"}},
            "extensions":{"urn:oxidal:gain:1":{},AUTHOR:{"origin":"oxidal_example"},
                "urn:oxidal:recipe:1":{"recipe":{"name":"First","scenes":[{"id":"clean"},{"id":"lead"}]}},
                SCENES_EXTENSION:{"fade_ms":10,"scenes":[
                    {"id":"clean","name":"Clean","gains":[{"node":"gain","port":0,"value":0.8}]},
                    {"id":"lead","name":"Lead","gains":[{"node":"gain","port":0,"value":1.2}]}
                ]}},
            "requiredExtensions":["urn:oxidal:gain:1",SCENES_EXTENSION]
        });
        Bundle::from_parts(serde_json::to_vec(&m).unwrap(), Default::default()).unwrap()
    }

    #[test]
    fn full_copy_is_stable_across_retries_and_keeps_raw_levels() {
        let original = source();
        let made = copy(&original, "First choice", &[], "request").unwrap();
        let retry = copy(&original, "First choice", &[], "request").unwrap();
        assert_eq!(made.revision(), retry.revision());
        assert_ne!(made.manifest().id, original.manifest().id);
        assert_eq!(
            LibraryOrigin::from_manifest(made.manifest()).unwrap(),
            LibraryOrigin::Mine
        );
        assert_eq!(
            LibraryOrigin::from_manifest(original.manifest()).unwrap(),
            LibraryOrigin::OxidalExample
        );
        assert_eq!(made.manifest().oxidal, original.manifest().oxidal);
        assert_eq!(
            made.manifest().scenes().unwrap(),
            original.manifest().scenes().unwrap()
        );
    }

    #[test]
    fn partial_copy_opens_on_kept_scene_and_rejects_foreign_or_repeated_choices() {
        let original = source();
        let made = copy(&original, "Just lead", &["lead".into()], "request").unwrap();
        assert_eq!(
            made.manifest().extensions["urn:oxidal:recipe:1"]["recipe"],
            json!({"name":"Just lead","scenes":[{"id":"lead"}]})
        );
        let scenes = made.manifest().scenes().unwrap().unwrap();
        assert_eq!(scenes.scenes.len(), 1);
        assert_eq!(scenes.initial_scene.as_deref(), Some("lead"));
        assert_eq!(scenes.scenes[0].gains[0].value, 1.2);
        assert_eq!(scene_list(original.manifest()).unwrap().len(), 2);
        for ids in [vec!["missing".into()], vec!["lead".into(), "lead".into()]] {
            assert!(copy(&original, "Invalid", &ids, "request").is_err());
        }
        assert!(copy(&original, " ", &[], "request").is_err());
        assert!(copy(&original, "Named", &[], "").is_err());
    }

    #[test]
    fn index_resolves_published_versions_and_hides_earlier_revisions() {
        let Library(ref root) = Library::new();
        let store = BundleStore::new(root.join("bundles"));
        let source = source();
        let first = store.save(&source).unwrap();
        let before = sound_index(root).unwrap();
        assert_eq!(before.len(), 3);
        assert!(before[0]["scene"].is_null());
        assert_eq!(before[2]["scene"], "lead");
        assert!(still_saved(root, &before[2]).unwrap());
        let mut edited = source.manifest().clone();
        edited.name = "Newer".into();
        let second = store
            .save(&Bundle::from_parts(edited.encode().unwrap(), Default::default()).unwrap())
            .unwrap();
        let mut catalog = CatalogStore::open(root.to_owned()).unwrap();
        catalog.supersede(Rig, &first, &second).unwrap();
        let after = sound_index(root).unwrap();
        assert_eq!(after.len(), 3);
        assert_eq!(after[1]["family"], first);
        assert_eq!(after[1]["revision"], second);
        assert_eq!(after[1]["version"], "main");
        assert!(!still_saved(root, &before[1]).unwrap());
        assert!(still_saved(root, &after[1]).unwrap());
        assert!(!still_saved(root, &json!({"revision":second,"scene":"gone"})).unwrap());
    }

    #[test]
    fn named_versions_of_one_sound_do_not_share_a_stale_marker() {
        use oxidal_presets::{VersionAction, VersionEdit};
        let fixture = Library::new();
        let root = &fixture.0;
        let store = BundleStore::new(root.join("bundles"));
        let first = store.save(&source()).unwrap();
        let mut catalog = CatalogStore::open(root.to_owned()).unwrap();
        let inventory = catalog
            .reconcile(crate::presets::catalog_items(root).unwrap())
            .unwrap();
        let created = catalog
            .edit_version(
                Rig,
                &first,
                VersionEdit {
                    request_id: "add".into(),
                    expected_revision: inventory.revision,
                    expected_content: first.clone(),
                    version: "main".into(),
                    action: VersionAction::Create {
                        name: "Reference".into(),
                    },
                },
            )
            .unwrap();
        let before = sound_index(root).unwrap();
        assert_eq!(before.len(), 6);
        let reference = before
            .iter()
            .find(|r| r["version_name"] == "Reference")
            .unwrap();
        let main = before.iter().find(|r| r["version"] == "main").unwrap();
        assert!(still_saved(root, reference).unwrap());
        catalog
            .edit_version(
                Rig,
                &first,
                VersionEdit {
                    request_id: "remove".into(),
                    expected_revision: created.catalog_revision,
                    expected_content: first.clone(),
                    version: created.preset.versions[1].id.clone(),
                    action: VersionAction::Delete,
                },
            )
            .unwrap();
        assert!(!still_saved(root, reference).unwrap());
        assert!(still_saved(root, main).unwrap());
    }
}
