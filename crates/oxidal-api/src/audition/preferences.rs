// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Existing one-line notes and explicitly saved audition choices share ai-taste.md.
use super::*;
use sha2::{Digest, Sha256};
const PREFIX: &str = "- Audition ";
fn read(path: &Path) -> Result<String> {
    match fs::read_to_string(path) {
        Ok(s) => Ok(s),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(io(e)),
    }
}

fn rows(text: &str) -> Vec<Value> {
    text.lines()
        .enumerate()
        .map(|(n, line)| {
            let mut row = line
                .strip_prefix(PREFIX)
                .and_then(|s| serde_json::from_str::<Value>(s).ok())
                .filter(|p| {
                    ["choice", "context", "guitar", "reason"]
                        .iter()
                        .all(|k| p[*k].is_string())
                })
                .unwrap_or_else(|| json!({"text":line.strip_prefix("- ").unwrap_or(line)}));
            row["id"] = json!(format!("{n}-{:x}", Sha256::digest(line)));
            row
        })
        .collect()
}

pub(super) fn show(dir: &Path, out: &mut Value) -> Result<()> {
    let (notes, prefs): (Vec<_>, Vec<_>) = rows(&read(&dir.join("ai-taste.md"))?)
        .into_iter()
        .filter(|p| p["text"] != "")
        .partition(|p| p["text"].is_string());
    out["preferences"] = json!(prefs);
    out["notes"] = json!(notes);
    Ok(())
}

pub(super) fn update(dir: &Path, action: &str, args: &Value, c: &Value) -> Result<()> {
    let path = dir.join("ai-taste.md");
    let _lock = oxidal_mcp::taste_lock(&path).map_err(io)?;
    let text = read(&path)?;
    let mut lines: Vec<_> = text.lines().map(str::to_owned).collect();
    let preference = |choice: &str, sound: &Value, alternatives: &Value| -> Result<String> {
        Ok(format!(
            "{PREFIX}{}",
            json!({"choice":choice,"sound":sound,"alternatives":alternatives,"guitar":field(args,"guitar")?,
            "context":field(args,"context")?,"reason":field(args,"reason")?})
        ))
    };
    match action {
        "reset" if args["confirm"] == true => lines.clear(),
        "forget" | "correct" => {
            let id = field(args, "preference")?;
            let items = rows(&text);
            let i = items
                .iter()
                .position(|p| p["id"] == id)
                .ok_or("This note has changed. Refresh first.")?;
            if action == "forget" {
                lines.remove(i);
            } else if items[i]["text"].is_string() {
                lines[i] = format!("- {}", field(args, "text")?);
            } else {
                let choice = field(args, "choice")?;
                lines[i] = if items[i]["choice"] == choice {
                    preference(choice, &items[i]["sound"], &items[i]["alternatives"])?
                } else {
                    preference(choice, &Value::Null, &Value::Null)?
                };
            }
        }
        "save_preference" if c["revealed"] == true && c["id"] == args["id"] => {
            let vote = field(c, "vote")?;
            let selected = LABELS.iter().position(|label| *label == vote);
            let sound = selected.map_or(&Value::Null, |i| &c["sounds"][i]);
            let choice = if selected.is_some() {
                format!(
                    "{} · {}",
                    sound["name"].as_str().unwrap_or("Saved preset"),
                    sound["scene_name"].as_str().unwrap_or("Opening scene")
                )
            } else {
                vote.to_owned()
            };
            let alternatives: Vec<_> = c["sounds"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|s| *s != sound)
                .collect();
            let value = preference(&choice, sound, &json!(alternatives))?;
            if !lines.contains(&value) {
                lines.push(value);
            }
        }
        "reset" => return Err("Confirm reset of all saved taste notes.".into()),
        _ => return Err("Vote before revealing and confirm which preference to save.".into()),
    }
    let mut value = lines.join("\n");
    if !lines.is_empty() {
        value.push('\n');
    }
    if value.len() > 256 * 1024 && value.len() > text.len() {
        return Err("Review old taste notes first.".into());
    }
    media::write_atomic(&path, value.as_bytes()).map_err(io)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn audition_preferences_are_explicit_and_revision_checked() {
        let dir = std::env::temp_dir().join(media::new_id());
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("ai-taste.md"), "- Warm\n- Warm\n").unwrap();
        let mut out = json!({});
        show(&dir, &mut out).unwrap();
        let change = json!({"preference":out["notes"][1]["id"],"text":"Bright"});
        update(&dir, "correct", &change, &Value::Null).unwrap();
        assert!(update(&dir, "forget", &change, &Value::Null).is_err());
        let args = json!({"id":"test","guitar":"S","context":"Clean","reason":"Both sound good"});
        let mut c = json!({"id":"test","vote":"Tie"});
        assert!(update(&dir, "save_preference", &args, &c).is_err());
        c["revealed"] = json!(true);
        update(&dir, "save_preference", &args, &c).unwrap();
        show(&dir, &mut out).unwrap();
        assert_eq!(out["notes"][1]["text"], "Bright");
        assert_eq!(out["preferences"][0]["choice"], "Tie");
        assert!(update(&dir, "reset", &args, &c).is_err());
        update(&dir, "reset", &json!({"confirm":true}), &c).unwrap();
        show(&dir, &mut out).unwrap();
        assert_eq!(out, json!({"preferences":[],"notes":[]}));
        fs::remove_dir_all(dir).unwrap();
    }
}
