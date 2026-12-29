// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Read-only maintenance previews. Never return deletion tokens.
use super::{Device, Value, json, list};
use std::collections::BTreeMap;

pub(super) fn duplicates(assets: &[Value]) -> Value {
    let mut originals = BTreeMap::<&str, Vec<&Value>>::new();
    let mut renders = BTreeMap::<(&str, u64, u64), Vec<Value>>::new();
    for a in assets {
        if let Some(hash) = a["source"]["sha256"].as_str().filter(|s| !s.is_empty()) {
            originals.entry(hash).or_default().push(&a["id"]);
        }
        for r in list(a, "renders") {
            if let (Some(hash), Some(rate), Some(channels)) = (
                r["sha256"].as_str().filter(|s| !s.is_empty()),
                r["rate"].as_u64(),
                r["channels"].as_u64(),
            ) {
                renders
                    .entry((hash, rate, channels))
                    .or_default()
                    .push(json!({"asset":a["id"],"rate":rate,"channels":channels}));
            }
        }
    }
    json!({"same_source":originals.into_values().filter(|g|g.len()>1).collect::<Vec<_>>(),
        "same_render":renders.into_values().filter(|g|g.len()>1).collect::<Vec<_>>()})
}

fn model(d: &Device, id: &Value) -> Result<Value, String> {
    let id = id
        .as_str()
        .filter(|s| {
            (1..=128).contains(&s.len())
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
        })
        .ok_or("Choose an installed local model ID.")?;
    let preview = d.get(&format!("models/local/removal?id={id}"))?;
    let users = &preview["model"]["protected_by"];
    if preview["model"]["id"] != id || !users.is_array() {
        return Err("Model reference check unavailable.".into());
    }
    Ok(
        json!({"id":id,"used_by":users,"blocked":preview["blocked"],"bytes":preview["model"]["bytes"],
        "unused_candidate":users==&json!([])&&preview.get("blocked").is_some_and(Value::is_null)}),
    )
}

fn scan(d: &Device, cursor: Option<&Value>) -> Result<Value, String> {
    const LIMIT: usize = 8;
    let mut path = "models/local?all=true".to_owned();
    if let Some(cursor) = cursor {
        let after = cursor
            .as_str()
            .filter(|s| {
                s.len() == 64
                    && s.bytes()
                        .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
            })
            .ok_or("Use the model cursor from the previous scan.")?;
        path.push_str("&after=");
        path.push_str(after);
    }
    let page = d.get(&path)?;
    let data = page["data"]
        .as_array()
        .ok_or("Model library unavailable.")?;
    let next = if data.len() > LIMIT {
        &data[LIMIT - 1]["id"]
    } else {
        &page["next"]
    };
    let checked = data
        .iter()
        .take(LIMIT)
        .map(|item| model(d, &item["id"]))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(json!({"checked":checked,"next":next}))
}

fn broken_links(d: &Device, path: &str, broken: impl Fn(&Value) -> bool) -> Value {
    let Ok(page) = d.get(path) else {
        return Value::Null;
    };
    let Some(links) = page["links"].as_array() else {
        return Value::Null;
    };
    json!(links.iter().filter(|row| broken(row)).collect::<Vec<_>>())
}

pub(super) fn preview(d: &Device, args: &Value) -> Result<Value, String> {
    let scan_models = match args.get("scan_models") {
        Some(Value::Bool(true)) if args.get("model").is_none() => scan(d, args.get("after"))?,
        None | Some(Value::Bool(false)) if args.get("after").is_none() => Value::Null,
        _ => {
            return Err(
                "Use scan_models=true with an optional after cursor, or choose one model.".into(),
            );
        }
    };
    let model = args.get("model").map(|m| model(d, m)).transpose()?;
    let media = d.get("media")?;
    let rehearsal = d.get("presets/set-list/rehearsal")?;
    let blocked = list(&rehearsal, "entries")
        .iter()
        .filter(|e| e["status"] == "blocked")
        .collect::<Vec<_>>();
    let mixes = broken_links(d, "media/song-links", |l| l["asset"].is_null());
    let sheets = broken_links(d, "media/sheets/links", |l| l["available"] == false);
    Ok(
        json!({"preview_only":true,"set_revision":rehearsal["revision"],"broken_entries":blocked,
        "broken_mix_links":mixes,"broken_sheet_links":sheets,
        "media":duplicates(list(&media,"assets")),"quarantined_count":list(&media,"quarantined").len(),
        "model":model,"model_scan":scan_models,
        "next":"Null link reports mean unavailable. Inspect links, saved versions and recordings in Library. Matching audio can have different uses. Remove items manually only after a fresh preview."}),
    )
}
