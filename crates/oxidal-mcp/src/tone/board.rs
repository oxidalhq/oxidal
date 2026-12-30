// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Photo labels come from the caller. No image, capture or preset file is
//! needed to choose local equivalents or share a wiring diagram.
use super::recipes::{detached, proposal, read};
use super::{Reply, Tools, Value, json, required, rows};
use crate::recipe;
use std::collections::BTreeMap;

pub(super) fn photo(t: &mut Tools, args: &Value) -> Reply {
    let observations = rows(args, "observations");
    if !(1..=12).contains(&observations.len()) {
        return Err("Supply one to twelve observed labels in signal order.".into());
    }
    let mut steps = Vec::new();
    let mut blocks = Vec::new();
    for item in observations {
        let kind = required(item, "kind")?;
        let query = required(item, "query")?;
        let search = |t: &mut Tools, q: &str| {
            t.call(
                "find_gear",
                &json!({"kind":kind,"query":q,"limit":6,"controls":false}),
            )
        };
        let mut found = search(t, query)?;
        let fallback = found["matches"] == 0;
        if fallback {
            found = search(t, "")?;
        }
        let (field, key) = if kind == "effect" {
            ("effects", "effect")
        } else {
            ("gear", "gear")
        };
        let candidates:Vec<_>=rows(&found,field).iter().map(|c|json!({"choice":c[key],"name":c["name"],"type":c["type"],"cabinet":c["cabinet"]})).collect();
        if item.get("choice").is_some() {
            let choice = required(item, "choice")?;
            if !candidates.iter().any(|v| v["choice"] == choice) {
                return Err(format!(
                    "Choose a listed {kind} for {query}. Refresh the candidates if the device changed."
                ));
            }
            blocks.push(json!({(key):choice}));
        }
        steps.push(json!({"kind":kind,"query":query,"choice":item["choice"],"candidates":candidates,
            "basis":if fallback {"No label match. Same role only."} else {"Search terms and role only."}}));
    }
    let mut result = json!({"observations":steps,"uncertainty":"A label cannot establish the model, knob settings or wiring. Confirm signal order and supply a listed choice for every observation. Use an amp-cab alone or an amp followed by a cab."});
    if blocks.len() == observations.len() {
        let r = json!({"name":args["name"].as_str().unwrap_or("Photo study"),"before":blocks,"scenes":[{"name":"Main"}]});
        result["copy"] = proposal(
            t,
            r,
            "Confirmed local choices in the supplied signal order. Compare controls and levels before saving.",
        )?;
    }
    Ok(result)
}

fn substitute(v: &mut Value, slots: &BTreeMap<String, String>) {
    match v {
        Value::Object(o) if o.get("gear").is_some_and(Value::is_string) => {
            if let Some(key) = o["gear"].as_str().and_then(|id| slots.get(id)) {
                o.insert("gear".into(), key.clone().into());
            }
        }
        Value::Object(o) => o.values_mut().for_each(|child| substitute(child, slots)),
        Value::Array(a) => a.iter_mut().for_each(|child| substitute(child, slots)),
        _ => {}
    }
}

fn portable(mut r: Value, shelf: &recipe::Shelf) -> Reply {
    let mut slots = BTreeMap::new();
    let mut manifest = Vec::new();
    for block in recipe::blocks(&r) {
        let Some(id) = block["gear"].as_str() else {
            continue;
        };
        if slots.contains_key(id) {
            continue;
        }
        let cap = shelf
            .captures
            .get(id)
            .ok_or("A capture is missing. Inspect this preset before exporting.")?;
        let key = format!("capture-{}", slots.len() + 1);
        manifest
            .push(json!({"key":key,"name":cap.name,"kind":cap.gear.replace("full-rig","amp-cab")}));
        slots.insert(id.to_owned(), key);
    }
    for key in ["before", "paths", "after"] {
        if let Some(section) = r.get_mut(key) {
            substitute(section, &slots);
        }
    }
    Ok(json!({"recipe":r,"captures":manifest,
        "next":"Only names, wiring and settings are shared. Review names before sharing. Use find_gear to replace every capture key with a local ID, verify effect URIs and run build_preset with only_check."}))
}

pub(super) fn export(t: &mut Tools, args: &Value) -> Reply {
    let source = read(t, required(args, "revision")?)?;
    let r = detached(source["recipe"].clone());
    let shelf = t.shelf(String::new());
    let (_, _, warnings) = recipe::build(&r, &shelf, "copy")?;
    let mut package = portable(r, &shelf)?;
    // Device diagnostics may include private file and instance identifiers.
    if !warnings.is_empty() || !rows(&source, "notes").is_empty() {
        package["warning"] =
            "Review read_preset notes and routing locally. Some settings may not carry over."
                .into();
    }
    Ok(package)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn export_reuses_placeholders_across_parallel_chains_and_keeps_settings() {
        let id = "rig:private";
        let captures = BTreeMap::from([(
            id.to_owned(),
            recipe::Capture {
                name: "Cab".into(),
                gear: "cab".into(),
                sha256: "private".into(),
                bytes: 22,
                source: json!({"path":"private"}),
            },
        )]);
        let shelf = recipe::Shelf {
            captures: &captures,
            plugins: &[],
            profile: String::new(),
            interface: Default::default(),
        };
        let package = portable(
            detached(json!({"replaces":"private","paths":{
            "one":[{"gear":id,"id":"private"}],"two":{"blocks":[{"gear":id}]}},
            "after":[{"effect":"urn:a","set":{"gain":2}}],"scenes":[{"name":"A","id":"private"}]})),
            &shelf,
        )
        .unwrap();
        assert_eq!(rows(&package, "captures").len(), 1);
        assert_eq!(package["recipe"]["paths"]["one"][0]["gear"], "capture-1");
        assert_eq!(
            package["recipe"]["paths"]["two"]["blocks"][0]["gear"],
            "capture-1"
        );
        assert_eq!(package["recipe"]["after"][0]["set"]["gain"], 2);
        assert!(!package.to_string().contains("private"));
    }
}
