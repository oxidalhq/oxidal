// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Refuses options that a tool does not have. A misspelt "only check" would
//! otherwise be ignored and save a preset that the player did not ask for.
use serde_json::Value;

const RECIPE: &[&str] = &[
    "name",
    "why",
    "genres",
    "before",
    "paths",
    "after",
    "scenes",
    "any_order",
    "fade_ms",
    "replaces",
];
const SCENE: &[&str] = &["id", "name", "mix", "blend", "off", "level_db", "set"];
const BLOCK: &[&str] = &[
    "id",
    "key",
    "gear",
    "size",
    "match_drive",
    "effect",
    "set",
    "off",
    "parallel",
];
const LANE: &[&str] = &["blocks", "level", "pan", "flip", "delay_ms"];

/// How many letters differ.
fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.chars().enumerate() {
        let mut before = row[0];
        row[0] = i + 1;
        for (j, y) in b.iter().enumerate() {
            let next = (before + usize::from(x != *y))
                .min(row[j] + 1)
                .min(row[j + 1] + 1);
            before = row[j + 1];
            row[j + 1] = next;
        }
    }
    row[b.len()]
}
fn meant<'a>(given: &str, known: &[&'a str]) -> Option<&'a str> {
    let words = |name: &str| {
        let mut words: Vec<String> = name
            .to_lowercase()
            .split(['_', '-', ' '])
            .map(str::to_owned)
            .collect();
        words.sort();
        words
    };
    known
        .iter()
        .find(|name| words(name) == words(given))
        .or_else(|| {
            known
                .iter()
                .filter(|name| distance(name, given) <= given.len() / 3)
                .min_by_key(|name| distance(name, given))
        })
        .copied()
}
fn refuse(place: &str, value: &Value, known: &[&str]) -> Result<(), String> {
    let Some(given) = value
        .as_object()
        .and_then(|fields| fields.keys().find(|key| !known.contains(&key.as_str())))
    else {
        return Ok(());
    };
    let hint = meant(given, known).map_or(String::new(), |name| format!(" Did you mean {name}?"));
    Err(format!(
        "{place} has no option \"{given}\".{hint} It has {}. Nothing was changed.",
        known.join(", ")
    ))
}

/// Compares a request with what the tool says it accepts.
pub(crate) fn check(tool: &str, input: &Value, args: &Value) -> Result<(), String> {
    let mut known: Vec<&str> = input["properties"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(name, _)| name.as_str())
        .collect();
    // Programs send these to be safe. They never do harm where a tool has no use for them.
    let extra = ["confirm", "confirm_consequences"];
    known.extend(extra.iter().filter(|name| args.get(**name).is_some()));
    refuse(tool, args, &known)
}

/// Compares a recipe with everything that a recipe can hold.
pub(crate) fn check_recipe(recipe: &Value) -> Result<(), String> {
    refuse("The recipe", recipe, RECIPE)?;
    for scene in recipe["scenes"].as_array().into_iter().flatten() {
        let name = scene["name"].as_str().unwrap_or("without a name");
        refuse(&format!("Scene {name}"), scene, SCENE)?;
    }
    for part in ["before", "after"] {
        blocks(&recipe[part])?;
    }
    lanes(&recipe["paths"])
}
fn blocks(list: &Value) -> Result<(), String> {
    for block in list.as_array().into_iter().flatten() {
        let name = ["key", "effect", "gear"]
            .iter()
            .find_map(|field| block[*field].as_str())
            .unwrap_or("without a key");
        refuse(&format!("Block {name}"), block, BLOCK)?;
        lanes(&block["parallel"])?;
    }
    Ok(())
}
fn lanes(paths: &Value) -> Result<(), String> {
    for (name, lane) in paths.as_object().into_iter().flatten() {
        refuse(&format!("Path {name}"), lane, LANE)?;
        blocks(if lane.is_object() {
            &lane["blocks"]
        } else {
            lane
        })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tools::{Access, LIST};
    use serde_json::json;

    fn asks(tool: &str, args: &Value) -> Result<(), String> {
        let found = LIST.iter().find(|t| t.name == tool).unwrap();
        check(tool, &found.describe(Access::Play)["inputSchema"], args)
    }
    #[test]
    fn a_misspelt_option_is_refused_with_the_right_name() {
        let args = json!({"revision": "a", "changes": [], "check_only": true});
        let why = asks("edit_preset", &args).unwrap_err();
        assert!(why.contains("Did you mean only_check?"), "{why}");
        let why = asks("load_preset", &json!({"revison": "a"})).unwrap_err();
        assert!(why.contains("Did you mean revision?"), "{why}");
        let why = asks("look", &json!({"everything": true})).unwrap_err();
        assert!(!why.contains("Did you mean"), "{why}");
        let args = json!({"revision": "a", "text": "Hold", "confirm_consequences": true});
        assert_eq!(asks("add_note", &args), Ok(()));
    }
    #[test]
    fn a_misspelt_word_in_a_recipe_is_refused_wherever_it_stands() {
        let good = json!({"name": "Clean", "any_order": true,
            "before": [{"effect": "x", "key": "wah", "off": true}],
            "paths": {"dry": [], "wet": {"level": 0.5, "blocks": [
                {"parallel": {"a": [{"gear": "1:2", "size": "lite"}], "b": []}}]}},
            "scenes": [{"name": "Lead", "mix": {"dry": 1}, "level_db": 2, "set": {"wah": {"x": 1}}}]});
        assert_eq!(check_recipe(&good), Ok(()));
        for (at, wrong, right) in [
            ("", "scene", "scenes"),
            ("/scenes/0", "level", "level_db"),
            ("/before/0", "sett", "set"),
            ("/paths/wet", "blokcs", "blocks"),
            ("/paths/wet/blocks/0/parallel/a/0", "sise", "size"),
        ] {
            let mut bad = good.clone();
            bad.pointer_mut(at).unwrap()[wrong] = json!(1);
            let why = check_recipe(&bad).unwrap_err();
            assert!(why.contains(&format!("\"{wrong}\"")), "{why}");
            assert!(why.contains(right), "{why}");
        }
    }
}
