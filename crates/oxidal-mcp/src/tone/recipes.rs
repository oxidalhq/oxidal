// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Assemble proposals from the device's current wiring, never from a stale
//! embedded recipe. Validate with the same builder without provisioning files.
use super::{Reply, Tools, Value, json, required, rows, text};
use crate::recipe;
use std::collections::BTreeMap;

pub(super) fn read(t: &mut Tools, id: &str) -> Reply {
    if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Use the 64-digit revision from read_preset.".into());
    }
    let mut result = t.call("read_preset", &json!({"revision":id}))?;
    if !result["recipe"].is_object() {
        return Err(
            "This wiring cannot be exported as a recipe. Inspect it with read_preset.".into(),
        );
    }
    Ok(result.take())
}

pub(super) fn detached(mut r: Value) -> Value {
    fn clean(v: &mut Value) {
        match v {
            Value::Object(m)
                if m.get("gear").is_some_and(Value::is_string)
                    || m.get("effect").is_some_and(Value::is_string) =>
            {
                m.remove("id");
            }
            Value::Object(m) => m.values_mut().for_each(clean),
            Value::Array(a) => a.iter_mut().for_each(clean),
            _ => {}
        }
    }
    for k in ["before", "paths", "after"] {
        if let Some(x) = r.get_mut(k) {
            clean(x);
        }
    }
    for scene in r
        .get_mut("scenes")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        if let Some(o) = scene.as_object_mut() {
            o.remove("id");
        }
    }
    if let Some(o) = r.as_object_mut() {
        o.remove("replaces");
    }
    r
}

pub(super) fn proposal(t: &Tools, r: Value, why: &str) -> Reply {
    let r = detached(r);
    let shelf = t.shelf(String::new());
    let (_, levels, warnings) = recipe::build(&r, &shelf, "copy")?;
    let pending: Vec<_> = recipe::blocks(&r)
        .into_iter()
        .filter_map(|block| {
            let key = block["gear"].as_str()?;
            shelf.captures.get(key)?.sha256.is_empty().then_some(key)
        })
        .collect();
    Ok(
        json!({"why":why,"recipe":r,"warnings":warnings,"capture_ids_to_prepare":pending,"chain":recipe::sketch(&r,&shelf),
        "levels_db":levels.iter().map(|(_,v)|v).collect::<Vec<_>>(),
        "next":"Only a recipe with local gear references. Validate with build_preset only_check before saving a new copy. Check levels with check_preset and CPU with look during playback."}),
    )
}

fn differences(a: &Value, b: &Value, path: &str, out: &mut Vec<Value>) {
    if a == b || out.len() >= 65 {
        return;
    }
    if let (Some(left), Some(right)) = (a.as_object(), b.as_object()) {
        for key in left
            .keys()
            .chain(right.keys().filter(|k| !left.contains_key(*k)))
        {
            let suffix = key.replace('~', "~0").replace('/', "~1");
            differences(&a[key], &b[key], &format!("{path}/{suffix}"), out);
        }
    } else if let (Some(left), Some(right)) = (a.as_array(), b.as_array()) {
        for i in 0..left.len().max(right.len()) {
            differences(&a[i], &b[i], &format!("{path}/{i}"), out);
        }
    } else {
        let check = if path.ends_with("/level_db") {
            "Compare relative scene level before loudness matching."
        } else if path.ends_with("/size") {
            "Check processor load and the attack of the same DI."
        } else if path.contains("/set/") {
            "Isolate this control on the same passage."
        } else if path.contains("/mix/") || path.contains("/blend/") {
            "Check the lane balance and mono cancellation."
        } else if path.ends_with("/name") || path.ends_with("/why") {
            "Label or description."
        } else {
            "Check the chain, bypass state and scene routing."
        };
        out.push(json!({"path":path,"before":a,"after":b,"check":check}));
    }
}
pub(super) fn compare(t: &mut Tools, args: &Value) -> Reply {
    let [a, b] = rows(args, "revisions") else {
        return Err("Choose two revisions.".into());
    };
    let left = read(t, a.as_str().unwrap_or_default())?;
    let right = read(t, b.as_str().unwrap_or_default())?;
    let mut diff = Vec::new();
    differences(
        &detached(left["recipe"].clone()),
        &detached(right["recipe"].clone()),
        "",
        &mut diff,
    );
    let overflow = diff.len() > 64;
    diff.truncate(64);
    Ok(
        json!({"revisions":args["revisions"],"chains":[left["chain"],right["chain"]],"notes":[left["notes"],right["notes"]],"differences":diff,"truncated":overflow}),
    )
}

fn select<'a>(r: &'a Value, wanted: &str) -> Result<&'a Value, String> {
    let mut it = rows(r, "scenes")
        .iter()
        .filter(|s| s["id"] == wanted || s["name"] == wanted);
    let scene = it.next().ok_or("No scene matches this name or ID.")?;
    if it.next().is_some() {
        return Err("Ambiguous scene. Use a unique scene ID.".into());
    }
    Ok(scene)
}

fn extract(r: &Value, want: &Value) -> Reply {
    let mut scene = select(r, required(want, "scene")?)?.clone();
    for key in ["name", "level_db"] {
        if let Some(v) = want.get(key) {
            scene[key] = v.clone();
        }
    }
    Ok(scene)
}

fn join(mut sources: Vec<(Value, Value)>, name: &str) -> Reply {
    let mut copy = sources.first().ok_or("Choose scenes to copy.")?.0.clone();
    let same = sources.iter().all(|(r, _)| {
        ["before", "paths", "after"]
            .iter()
            .all(|k| r[*k] == copy[*k])
    });
    if same {
        copy["name"] = name.into();
        copy["scenes"] = json!(sources.into_iter().map(|(_, s)| s).collect::<Vec<_>>());
        return Ok(copy);
    }
    // Different serial rigs get one path per scene. Namespace each control
    // so a bypass or override cannot refer to a different scene's block.
    let mut paths = json!({});
    let mut scenes = Vec::new();
    for (index, (r, scene)) in sources.iter_mut().enumerate() {
        if r["paths"].as_object().is_some_and(|p| !p.is_empty()) || !scene["mix"].is_null() {
            return Err("For different chains use serial presets. For a parallel rig choose scenes with the same routing.".into());
        }
        let lane = format!("lane{}", index + 1);
        let mut blocks: Vec<_> = rows(r, "before")
            .iter()
            .chain(rows(r, "after"))
            .cloned()
            .collect();
        for b in &mut blocks {
            if b["parallel"].is_object() && !recipe::is_level(b) {
                return Err("Parallel sections need the same routing.".into());
            }
            if let Some(key) = b["key"].as_str() {
                b["key"] = format!("{lane}-{key}").into();
            }
        }
        // Only level controls are left to blend here.
        for field in ["set", "blend"] {
            if let Some(held) = scene[field].as_object() {
                let mut renamed = json!({});
                for (key, value) in held {
                    renamed[format!("{lane}-{key}")] = value.clone();
                }
                scene[field] = renamed;
            }
        }
        if let Some(off) = scene["off"].as_array() {
            scene["off"] = json!(
                off.iter()
                    .map(|key| format!("{lane}-{}", key.as_str().unwrap_or_default()))
                    .collect::<Vec<_>>()
            );
        }
        paths[&lane] = json!(blocks);
        scene["mix"] = json!({(lane):1.0});
        scenes.push(scene.take());
    }
    Ok(json!({"name":name,"paths":paths,"scenes":scenes}))
}

pub(super) fn combine(t: &mut Tools, args: &Value) -> Reply {
    let selected = rows(args, "scenes");
    if !(1..=16).contains(&selected.len()) {
        return Err("Choose 1 to 16 scenes.".into());
    }
    let mut cache = BTreeMap::new();
    let mut sources = Vec::new();
    let mut notes = Vec::new();
    for want in selected {
        let id = required(want, "revision")?;
        if !cache.contains_key(id) {
            let item = read(t, id)?;
            notes.extend_from_slice(rows(&item, "notes"));
            cache.insert(id, item["recipe"].clone());
        }
        let r = &cache[id];
        let scene = extract(r, want)?;
        sources.push((detached(r.clone()), scene));
    }
    let r = join(sources, args["name"].as_str().unwrap_or("Selected scenes"))?;
    let mut answer = proposal(
        t,
        r,
        "Selected scenes in request order. Shared chains stay shared. Different serial chains play on separate paths.",
    )?;
    answer["source_notes"] = json!(notes);
    Ok(answer)
}

fn move_block(r: &mut Value, slot: &str, to: usize) -> Result<(), String> {
    let (base, n) = slot.rsplit_once('/').ok_or("Choose a serial block.")?;
    let from = n.parse::<usize>().map_err(|_| "Choose a block by index.")?;
    let chain = r
        .pointer_mut(base)
        .and_then(Value::as_array_mut)
        .ok_or("Choose a serial section.")?;
    if from >= chain.len() || to >= chain.len() {
        return Err("This block position is out of range.".into());
    }
    let block = chain.remove(from);
    chain.insert(to, block);
    Ok(())
}

fn slot_block<'a>(r: &'a Value, slot: &str) -> Result<&'a Value, String> {
    let block = r.pointer(slot).ok_or("The recipe has no block there.")?;
    if !recipe::blocks(r).iter().any(|&v| std::ptr::eq(v, block)) {
        return Err("Choose a block in before, paths or after.".into());
    }
    Ok(block)
}

fn four_scenes(amp: &Value, cab: Option<&Value>, pedals: &[Value]) -> Reply {
    if pedals.len() < 2 {
        return Err("Choose a four-scene source or install two drive pedals for independent rhythm and dirt paths.".into());
    }
    let mut after = vec![json!({"gear":amp["gear"]})];
    if amp["type"] == "amp" {
        after.push(
            json!({"gear":cab.ok_or("A separate amplifier needs an installed cabinet.")?["gear"]}),
        );
    }
    Ok(
        json!({"name":"Four voices","paths":{"clean":[],"rhythm":[{"gear":pedals[0]["gear"]}],"dirt":[{"gear":pedals[1]["gear"]}]},"after":after,
        "scenes":[{"name":"Clean","mix":{"clean":1}},{"name":"Rhythm","mix":{"rhythm":1}},{"name":"Dirt","mix":{"dirt":1}},{"name":"Lead","mix":{"dirt":1},"level_db":2}]}),
    )
}

fn source_kind(t: &Tools, block: &Value) -> String {
    if block["effect"].is_string() {
        return "effect".to_owned();
    }
    t.shelf(String::new())
        .captures
        .get(text(block, "gear"))
        .map(|c| c.gear.replace("full-rig", "amp-cab"))
        .unwrap_or_default()
}

pub(super) fn family(t: &mut Tools, args: &Value) -> Reply {
    let mut kind = text(args, "kind").to_owned();
    let slot = text(args, "slot");
    let source = if args.get("revision").is_some() {
        let original = read(t, required(args, "revision")?)?;
        let mut r = detached(original["recipe"].clone());
        r["name"] = args["name"].as_str().unwrap_or("Tone study").into();
        let block = slot_block(&r, slot)?;
        let role = source_kind(t, block);
        if kind.is_empty() {
            kind = role.clone();
        }
        if !role.is_empty() && role != kind {
            return Err(format!("Choose another {role} to keep this routing."));
        }
        if let Some(n) = args.get("move_to") {
            move_block(
                &mut r,
                slot,
                n.as_u64().ok_or("Use a position starting at zero.")? as usize,
            )?;
            return proposal(t, r, "One block moved within its serial section.");
        }
        if let Some(size) = args.get("size") {
            if !block["gear"].is_string() || matches!(role.as_str(), "cab" | "space") {
                return Err("Only NAM models use Lite or Full.".into());
            }
            r.pointer_mut(slot).ok_or("Missing block.")?["size"] = size.clone();
            return proposal(
                t,
                r,
                "Compare the same capture at this size. Measure actual CPU during playback.",
            );
        }
        Some(r)
    } else {
        None
    };
    if kind.is_empty() {
        return Err("Choose a gear kind or a known block.".into());
    }
    let search = |t: &mut Tools, k: &str, q: &str| {
        t.call(
            "find_gear",
            &json!({"kind":k,"query":q,"limit":6,"controls":false}),
        )
    };
    let mut found = search(t, &kind, text(args, "query"))?;
    let fallback = found["matches"] == 0 && !text(args, "query").is_empty();
    if fallback {
        found = search(t, &kind, "")?;
    }
    let (field, key) = if kind == "effect" {
        ("effects", "effect")
    } else {
        ("gear", "gear")
    };
    let matches = rows(&found, field);
    let mut choices = Vec::new();
    let mut excluded = Vec::new();
    let generate = source.is_none() && matches!(kind.as_str(), "amp" | "amp-cab");
    let mut pedals = Vec::new();
    let mut cab = None;
    if generate {
        let _ = search(t, "effect", "")?;
        pedals.extend_from_slice(rows(&search(t, "pedal", "")?, "gear"));
        if kind == "amp" {
            cab = rows(&search(t, "cab", "")?, "gear").first().cloned();
        }
    }
    for candidate in matches {
        let mut r = if let Some(base) = &source {
            if base.pointer(slot).is_some_and(|b| b[key] == candidate[key]) {
                continue;
            }
            let mut r = base.clone();
            r.pointer_mut(slot).ok_or("Missing block.")?[key] = candidate[key].clone();
            r
        } else if generate {
            match four_scenes(candidate, cab.as_ref(), &pedals) {
                Ok(r) => r,
                Err(e) => {
                    excluded.push(json!({"name":candidate["name"],"why":e}));
                    continue;
                }
            }
        } else {
            break;
        };
        r["name"] = format!("{} {}", text(&r, "name"), choices.len() + 1).into();
        match proposal(
            t,
            r,
            if generate {
                "Shared amp and cabinet layout. Confirm both pedals suit the player and check CPU."
            } else {
                "Same role and routing. Compare the changed slot on the same DI."
            },
        ) {
            Ok(mut p) => {
                p["candidate"] = candidate.clone();
                choices.push(p);
            }
            Err(e) => excluded.push(json!({"name":candidate["name"],"why":e})),
        }
        if choices.len() == 3 {
            break;
        }
    }
    Ok(
        json!({"kind":kind,"candidates":matches,"used_role_fallback":fallback,"copies":choices,"excluded":excluded,
        "uncertainty":"Names or photo labels suggest a role only. Confirm the gear and signal order. A role match does not establish tonal similarity."}),
    )
}

fn adjust_level(scene: &mut Value, step: f64) -> Result<(), String> {
    let now = scene["level_db"].as_f64().unwrap_or(0.);
    let next = (now + step).clamp(-12., 12.);
    if next == now {
        return Err("The scene is already at that output limit.".into());
    }
    scene["level_db"] = next.into();
    Ok(())
}

fn reduce_model(t: &Tools, r: &mut Value) -> Result<(), String> {
    let shelf = t.shelf(String::new());
    let models = recipe::blocks(r)
        .iter()
        .filter(|b| {
            shelf
                .captures
                .get(text(b, "gear"))
                .is_some_and(recipe::is_model)
        })
        .count();
    fn reduce(v: &mut Value, shelf: &recipe::Shelf, models: usize) -> bool {
        match v {
            Value::Object(m) if m.get("gear").is_some_and(Value::is_string) => {
                if shelf
                    .captures
                    .get(m["gear"].as_str().unwrap_or_default())
                    .is_some_and(recipe::is_model)
                    && (m.get("size") == Some(&json!("full"))
                        || (!m.contains_key("size") && models <= 3))
                {
                    m.insert("size".into(), json!("lite"));
                    return true;
                }
                false
            }
            Value::Object(m) => m.values_mut().any(|b| reduce(b, shelf, models)),
            Value::Array(a) => a.iter_mut().any(|b| reduce(b, shelf, models)),
            _ => false,
        }
    }
    for key in ["before", "after", "paths"] {
        if let Some(section) = r.get_mut(key)
            && reduce(section, &shelf, models)
        {
            return Ok(());
        }
    }
    Err("No Full model to reduce. Try a simpler chain.".into())
}

fn pan(r: &mut Value, wide: bool) -> Result<(), String> {
    let paths = r["paths"]
        .as_object_mut()
        .ok_or("Choose a rig with parallel paths to change the stereo layout.")?;
    for (i, lane) in paths.values_mut().enumerate() {
        let old = lane["pan"].as_f64().unwrap_or(0.);
        let next = if wide {
            if i % 2 == 0 { -0.5 } else { 0.5 }
        } else {
            0.
        };
        if old != next {
            if lane.is_array() {
                *lane = json!({"blocks":lane.take()});
            }
            lane["pan"] = next.into();
            return Ok(());
        }
    }
    Err("No lane pan to change. Check stereo effects in isolation.".into())
}

fn mute_lane(scene: &mut Value, lane: &str) -> Result<(), String> {
    let mix = scene["mix"]
        .as_object_mut()
        .ok_or("Choose a scene that mixes at least two parallel paths.")?;
    let active = |v: &Value| v.as_f64().is_some_and(|n| n > 0.);
    if !mix.get(lane).is_some_and(active) || !mix.iter().any(|(name, v)| name != lane && active(v))
    {
        return Err("Choose an active lane and leave another playing.".into());
    }
    mix.insert(lane.to_owned(), json!(0));
    Ok(())
}

fn toggle(r: &mut Value, chosen: usize, key: &str) -> Result<(), String> {
    let defaults: Vec<_> = recipe::blocks(r)
        .into_iter()
        .filter(|b| b["off"] == true)
        .map(|b| b["key"].clone())
        .collect();
    let scenes = r["scenes"]
        .as_array_mut()
        .ok_or("This rig has no scenes.")?;
    // Writing a scene list replaces every default bypass. Spell out all
    // inherited states so an unrelated block stays off after the change.
    for scene in scenes.iter_mut() {
        if scene["off"].is_null() {
            scene["off"] = json!(defaults);
        }
    }
    let off = scenes[chosen]["off"]
        .as_array_mut()
        .ok_or("Expected a list of bypassed blocks.")?;
    if off.iter().any(|k| k == key) {
        off.retain(|k| k != key);
    } else {
        off.push(key.into());
    }
    // With no remaining bypass entry for this block the builder uses its
    // initial state, so clear that state when enabling it in all scenes.
    if defaults.iter().any(|v| v == key)
        && !scenes
            .iter()
            .any(|s| rows(s, "off").iter().any(|k| k == key))
    {
        fn enable(v: &mut Value, key: &str) {
            match v {
                Value::Object(o)
                    if o.get("key").is_some_and(|k| k == key)
                        && (o.contains_key("effect") || o.contains_key("gear")) =>
                {
                    o.remove("off");
                }
                Value::Object(o) => o.values_mut().for_each(|v| enable(v, key)),
                Value::Array(a) => a.iter_mut().for_each(|v| enable(v, key)),
                _ => {}
            }
        }
        enable(r, key);
    }
    Ok(())
}

fn repair_scene(r: &Value, take: &Value) -> Result<usize, String> {
    let scenes = rows(r, "scenes");
    if let Some(id) = take["scene"].as_str() {
        return scenes
            .iter()
            .position(|s| s["id"] == id)
            .ok_or_else(|| "The audition scene ID no longer matches this rig.".into());
    }
    if scenes.len() == 1 {
        return Ok(0);
    }
    let scene = select(r, required(take, "scene_name")?)?;
    scenes
        .iter()
        .position(|s| std::ptr::eq(s, scene))
        .ok_or_else(|| "Choose a named scene.".into())
}

pub(super) fn repair(t: &mut Tools, args: &Value, take: &Value) -> Reply {
    let source = read(t, required(take, "revision")?)?;
    let mut r = source["recipe"].clone();
    let chosen = repair_scene(&r, take)?;
    let goal = args["goal"].as_str().unwrap_or("headroom");
    let why = match goal {
        "lighter" => {
            reduce_model(t, &mut r)?;
            "Try one Full model at Lite. Check transient changes and measure CPU."
        }
        "phase" => {
            mute_lane(&mut r["scenes"][chosen], required(args, "lane")?)?;
            "Mute one lane in this scene only. Recheck mono loss on the same DI and compare level matched. A change alone does not prove cancellation."
        }
        "bypass" => {
            let block = slot_block(&r, required(args, "slot")?)?;
            let key = required(block, "key")?.to_owned();
            toggle(&mut r, chosen, &key)?;
            "Toggle one block in this scene. Check raw peaks and pause noise as well as matched playback."
        }
        "gate" | "noise" => {
            let shelf = t.shelf(String::new());
            let mut gates = recipe::blocks(&r).into_iter().filter(|b| {
                let Some(uri) = b["effect"].as_str() else {
                    return false;
                };
                uri.to_lowercase().contains("gate")
                    || shelf
                        .plugins
                        .iter()
                        .any(|p| p["uri"] == uri && text(p, "name").to_lowercase().contains("gate"))
            });
            let gate = gates
                .next()
                .ok_or("No gate. Compare the same input with one gain stage bypassed.")?;
            if gates.next().is_some() {
                return Err("Several gates. Use bypass and choose one slot.".into());
            }
            let key = required(gate, "key")?.to_owned();
            toggle(&mut r, chosen, &key)?;
            "Toggle the gate in this scene only. Compare quiet note endings and pauses on the same DI."
        }
        "mono" | "stereo" => {
            pan(&mut r, goal == "stereo")?;
            "Change one lane pan. Recheck mono loss and stereo balance in every scene."
        }
        "mix" => {
            let peak = take["measurements"]["peak_dbfs"]
                .as_f64()
                .or_else(|| take["peak_dbfs"].as_f64())
                .ok_or("Measure raw peak before lifting this scene.")?;
            if peak + 1.5 > -1. {
                return Err(
                    "Insufficient peak margin. Lower the backing or test a different arrangement."
                        .into(),
                );
            }
            adjust_level(&mut r["scenes"][chosen], 1.5)?;
            "Test a small lift against the backing track with the same mix. Check peak margin before playback."
        }
        "headroom" | "headphones" | "recording" | "practice" | "guitar" => {
            let step = match goal {
                "headphones" | "practice" => -6.,
                "guitar" => -1.5,
                _ => -3.,
            };
            adjust_level(&mut r["scenes"][chosen], step)?;
            "Reduce relative scene output only. Check gain before the amp separately. For another guitar, repeat with its own DI and trim."
        }
        _ => return Err("Unknown repair goal.".into()),
    };
    r["name"] = args["name"].as_str().unwrap_or("Tone repair").into();
    let mut copy = proposal(t, r, why)?;
    copy["source_notes"] = source["notes"].clone();
    copy["revision"] = take["revision"].clone();
    copy["scene"] = take["scene"].clone();
    Ok(copy)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn source(effect: &str) -> Value {
        json!({"name":"Source","before":[{"effect":effect,"key":"drive","id":"block"}],
            "scenes":[{"name":"Clean","id":"old","off":["drive"]},{"name":"Lead","level_db":2,"set":{"drive":{"gain":4}}}],"replaces":"old"})
    }

    #[test]
    fn independent_copies_drop_writer_identity_but_keep_settings_and_levels() {
        let original = source("One");
        let copy = detached(original.clone());
        assert!(copy["replaces"].is_null());
        assert!(copy["before"][0]["id"].is_null());
        assert!(copy["scenes"][0]["id"].is_null());
        assert_eq!(copy["scenes"][1], original["scenes"][1]);
        assert_eq!(original["scenes"][0]["id"], "old");
        let a = extract(&original, &json!({"scene":"Lead","name":"Solo"})).unwrap();
        let b = extract(&original, &json!({"scene":"old"})).unwrap();
        let r = join(vec![(copy.clone(), a), (copy, b)], "Shared").unwrap();
        assert_eq!(r["scenes"][0]["level_db"], 2);
        assert_eq!(r["scenes"][0]["name"], "Solo");
        assert!(r["paths"].is_null());
    }

    #[test]
    fn two_serial_rigs_remap_key_collisions_and_use_only_one_path_per_scene() {
        let a = detached(source("One"));
        let b = detached(source("Two"));
        let r = join(
            vec![
                (a.clone(), a["scenes"][0].clone()),
                (b.clone(), b["scenes"][1].clone()),
            ],
            "Pair",
        )
        .unwrap();
        assert_eq!(r["paths"]["lane2"][0]["key"], "lane2-drive");
        assert_eq!(r["scenes"][0]["off"], json!(["lane1-drive"]));
        assert_eq!(r["scenes"][1]["set"]["lane2-drive"]["gain"], 4);
        assert_eq!(r["scenes"][1]["mix"], json!({"lane2":1.}));
        assert_eq!(r["scenes"][1]["level_db"], 2);
    }

    #[test]
    fn level_controls_go_along_with_their_chain_but_other_sections_do_not() {
        let with = |lanes: Value| {
            let mut a = detached(source("One"));
            let block = json!({"parallel": lanes, "key": "push"});
            a["before"].as_array_mut().unwrap().push(block);
            a["scenes"][0]["blend"] = json!({"push": {"level": 0.5}});
            let b = detached(source("Two"));
            let scenes = [a["scenes"][0].clone(), b["scenes"][1].clone()];
            let [one, two] = scenes;
            join(vec![(a, one), (b, two)], "Pair")
        };
        let r = with(json!({"level": []})).unwrap();
        let lane = rows(&r["paths"], "lane1");
        assert_eq!(lane.last().unwrap()["key"], "lane1-push");
        assert_eq!(
            r["scenes"][0]["blend"],
            json!({"lane1-push": {"level": 0.5}})
        );
        assert!(with(json!({"level": [], "other": []})).is_err());
    }

    #[test]
    fn separate_amp_requires_cab_and_two_pedals_for_four_scene_template() {
        let pedals = [json!({"gear":"1:2"}), json!({"gear":"2:3"})];
        let amp = json!({"type":"amp","gear":"3:4"});
        assert!(four_scenes(&amp, None, &pedals).is_err());
        let cab = json!({"gear":"4:5"});
        let mut r = four_scenes(&amp, Some(&cab), &pedals).unwrap();
        assert_eq!(rows(&r, "scenes").len(), 4);
        assert_eq!(r["after"][1], cab);
        assert_eq!(r["scenes"][3]["level_db"], 2);
        assert!(slot_block(&r, "/scenes/0").is_err());
        assert!(slot_block(&r, "/after/1").is_ok());
        assert!(move_block(&mut r, "/after/1", 2).is_err());
        move_block(&mut r, "/after/1", 0).unwrap();
        assert_eq!(r["after"][0], cab);
    }

    #[test]
    fn phase_test_keeps_another_active_lane_and_its_gain() {
        let mut scene = json!({"mix":{"a":0.3,"b":1,"c":0}});
        assert!(mute_lane(&mut scene, "c").is_err());
        mute_lane(&mut scene, "b").unwrap();
        assert_eq!(scene["mix"], json!({"a":0.3,"b":0,"c":0}));
        assert!(mute_lane(&mut scene, "a").is_err());
    }
    #[test]
    fn bypass_test_preserves_unrelated_defaults_and_other_scenes() {
        let mut r = json!({"before":[{"effect":"gate","key":"a","off":true},{"effect":"delay","key":"b","off":true}],
            "scenes":[{"name":"One"},{"name":"Two"}]});
        toggle(&mut r, 0, "a").unwrap();
        assert_eq!(r["scenes"][0]["off"], json!(["b"]));
        assert_eq!(r["scenes"][1]["off"], json!(["a", "b"]));
        toggle(&mut r, 1, "a").unwrap();
        assert!(r["before"][0].get("off").is_none());
        assert_eq!(r["before"][1]["off"], true);
    }
    #[test]
    fn scene_id_overrides_a_name_and_must_still_exist() {
        let r = source("Echo");
        assert_eq!(
            repair_scene(&r, &json!({"scene":"old","scene_name":"Lead"})).unwrap(),
            0
        );
        assert!(repair_scene(&r, &json!({"scene":"missing","scene_name":"Clean"})).is_err());
    }
    #[test]
    fn repair_respects_scene_limits_and_pan_moves_one_lane() {
        let mut r = json!({"paths":{"x":[],"y":[]},"scenes":[{"level_db":11.5}]});
        adjust_level(&mut r["scenes"][0], 1.5).unwrap();
        assert_eq!(r["scenes"][0]["level_db"], 12.);
        assert!(adjust_level(&mut r["scenes"][0], 1.5).is_err());
        pan(&mut r, true).unwrap();
        assert_eq!(r["paths"]["x"]["pan"], -0.5);
        assert_eq!(r["paths"]["y"], json!([]));
    }
}
