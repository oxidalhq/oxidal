// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Songs: split a song into stems, make a backing track without the player's
//! own part, keep the chord sheet and join both to a preset. The splitting
//! runs on the device and takes minutes, so `prepare` is called again until it
//! has nothing left to do. It never removes or replaces the player's own files.
//! @see docs/ai-assistants.md
use crate::device::Device;
use serde_json::{Value, json};

const STEMS: [(&str, &[&str]); 2] = [
    (
        "six",
        &["vocals", "drums", "bass", "other", "guitar", "piano"],
    ),
    ("four", &["vocals", "drums", "bass", "other"]),
];

fn text<'v>(v: &'v Value, key: &str) -> &'v str {
    v[key].as_str().unwrap_or("")
}
fn list<'v>(v: &'v Value, key: &str) -> &'v [Value] {
    v[key].as_array().map(Vec::as_slice).unwrap_or(&[])
}
fn stems(mode: &str) -> &'static [&'static str] {
    STEMS.iter().find(|(m, _)| *m == mode).map_or(&[], |s| s.1)
}

/// The backing tracks with their stems, mixes, sheets and running split.
pub fn find(device: &Device, query: &str) -> Result<Value, String> {
    let media = device.get("media")?;
    let songs = device.get("media/songs")?;
    let sheets = device.get("media/sheets")?;
    let links = device.get("media/song-links")?;
    let running = device.get("media/split-job")?;
    let mixes: Vec<&str> = list(&songs, "songs")
        .iter()
        .flat_map(|s| list(s, "mixes"))
        .map(|m| text(m, "asset"))
        .collect();
    let wanted = query.to_lowercase();
    let found: Vec<Value> = list(&media, "assets")
        .iter()
        .filter(|a| a["kind"] == "backing" && !mixes.contains(&text(a, "id")))
        .filter(|a| text(a, "title").to_lowercase().contains(&wanted))
        .map(|a| {
            let id = text(a, "id");
            let song = list(&songs, "songs").iter().find(|s| s["source"] == id);
            let of = |key: &str, field: &str| -> Vec<Value> {
                song.map_or(&[][..], |s| list(s, key))
                    .iter()
                    .map(|x| x[field].clone())
                    .collect()
            };
            let length = &list(a, "renders").first().cloned().unwrap_or(Value::Null);
            let seconds = length["frames"].as_f64().unwrap_or(0.0)
                / length["rate"].as_f64().unwrap_or(1.0).max(1.0);
            let used: Vec<_> = list(&links, "links")
                .iter()
                .filter(|l| l["mix"]["source"] == id)
                .map(|l| l["target"]["preset"]["id"].clone())
                .collect();
            json!({"song": id, "title": a["title"], "seconds": seconds.round(), "stems": of("splits", "mode"),
                "backing_tracks": of("mixes", "title"), "linked_presets": used,
                "splitting": (running["source"] == id).then(|| running["job"]["progress"].clone())})
        })
        .collect();
    Ok(
        json!({"songs": found, "chord_sheets": list(&sheets, "sheets").iter().map(|s| json!({"sheet": s["id"], "title": s["title"]})).collect::<Vec<_>>(),
        "add_a_song": "Use send_song for an MP3 or WAV on the player's computer, or the player adds it in Oxidal: the Player, then Backing tracks. Oxidal splits it itself, so no other program is needed."}),
    )
}

/// Does the next steps that are possible now and says what is left.
pub fn prepare(device: &Device, args: &Value) -> Result<Value, String> {
    let preset = text(args, "preset");
    if !preset.is_empty() {
        device.get(&format!("presets/rigs/{preset}"))?;
    }
    let (sheet, song) = (&args["chord_sheet"], text(args, "song"));
    if song.is_empty() && sheet.is_null() {
        return Err("Send a song from find_song, a chord_sheet, or both.".into());
    }
    let mut done: Vec<String> = Vec::new();
    let mut waiting = false;
    let mut track = String::new();
    if !song.is_empty() {
        let media = device.get("media")?;
        let asset = list(&media, "assets")
            .iter()
            .find(|a| a["id"] == song)
            .ok_or("No song has that ID. Use find_song.")?;
        let title = text(asset, "title");
        let without: Vec<&str> = match args["without"].as_array() {
            None => vec!["guitar"],
            Some(names) => names.iter().filter_map(Value::as_str).collect(),
        };
        if let Some(odd) = without.iter().find(|w| !stems("six").contains(w)) {
            return Err(format!(
                "No stem is called \"{odd}\". Use {}.",
                stems("six").join(", ")
            ));
        }
        if without.is_empty() {
            // The whole song: nothing to split, and it can carry the sheet.
            track = song.into();
            done.push("Kept the song whole, with every part in it.".into());
            if !preset.is_empty() {
                done.push("The song was not joined to the preset: only a backing track without some parts can be. Its timeline still changes the sound.".into());
            }
        } else {
            match split(device, song, &without)? {
                Err(state) => {
                    waiting = true;
                    done.push(state);
                }
                Ok((id, mode)) => {
                    let (mix, asset, made) = backing(device, song, title, &id, &mode, &without)?;
                    if !made {
                        crate::session::reused(device, "mix", &mix)?;
                    }
                    done.push(if made {
                        format!("Made a backing track without {}.", without.join(" and "))
                    } else {
                        "The backing track was already there.".into()
                    });
                    track = asset;
                    if !preset.is_empty() {
                        done.push(link_song(device, preset, song, &mix)?);
                    }
                }
            }
        }
    }
    let mut kept = Value::Null;
    if !sheet.is_null() {
        let (id, note) = save_sheet(device, sheet)?;
        done.push(note);
        kept = json!(id);
        if !preset.is_empty() {
            let target = json!({"kind": "preset", "preset": {"kind": "rig", "id": preset}});
            done.push(link_sheet(device, target, &id, "preset")?);
        }
        if !track.is_empty() {
            let target = json!({"kind": "track", "asset": track});
            let what = if track == song {
                "song"
            } else {
                "backing track"
            };
            done.push(link_sheet(device, target, &id, what)?);
        }
    }
    let next = if waiting {
        "The song is being split on the device, which takes minutes and uses its processor. Tell the player, then call prepare_song again with the same values to finish."
    } else {
        "Finished. The player can open Timeline to set up scene changes and turn Follow on."
    };
    Ok(json!({"finished": !waiting, "steps": done, "sheet": kept, "next": next}))
}

/// The stems that can leave out the wanted parts, or how far the split is.
fn split(
    device: &Device,
    song: &str,
    without: &[&str],
) -> Result<Result<(String, String), String>, String> {
    let songs = device.get("media/songs")?;
    let ready = list(&songs, "songs")
        .iter()
        .filter(|s| s["source"] == song)
        .flat_map(|s| list(s, "splits"))
        .find(|s| without.iter().all(|w| stems(text(s, "mode")).contains(w)));
    if let Some(split) = ready {
        return Ok(Ok((text(split, "id").into(), text(split, "mode").into())));
    }
    let running = device.get("media/split-job")?;
    if running["source"].is_string() {
        let percent = &running["job"]["progress"]["percent"];
        return Ok(Err(if running["source"] == song {
            let waits = if running["job"]["progress"]["waiting"] == true {
                " It waits while the playing sound needs the processor."
            } else {
                ""
            };
            format!("Splitting, {percent}% done.{waits}")
        } else {
            format!("Another song is being split first, {percent}% done.")
        }));
    }
    let modes = device.get("media/split-options")?;
    let mode = STEMS
        .iter()
        .filter(|(mode, _)| list(&modes, "modes").iter().any(|m| m == mode))
        .find(|(_, names)| without.iter().all(|w| names.contains(w)))
        .ok_or("The splitter that separates those parts is not installed. The player can add it in Oxidal under Settings. To use the song as it is, send without as an empty list.")?
        .0;
    let request = crate::device::new_id()?;
    device.post(
        &format!("media/songs/{song}/split-job"),
        &json!({"mode": mode, "requestId": request}),
    )?;
    Ok(Err(format!("Started splitting into {mode} parts.")))
}

/// Finds or makes the mix that leaves out the player's part.
fn backing(
    device: &Device,
    song: &str,
    title: &str,
    split: &str,
    mode: &str,
    without: &[&str],
) -> Result<(String, String, bool), String> {
    let mut recipe = json!({"mode": mode});
    for name in stems(mode) {
        recipe[*name] =
            json!({"muted": without.contains(name), "solo": false, "gain_tenths_db": 0});
    }
    let songs = device.get("media/songs")?;
    let same = list(&songs, "songs")
        .iter()
        .filter(|s| s["source"] == song)
        .flat_map(|s| list(s, "mixes"))
        .find(|m| m["split"] == split && m["recipe"] == recipe)
        .cloned();
    let made = same.is_none();
    let mix = match same {
        Some(mix) => mix,
        None => {
            let name = if without.is_empty() {
                format!("{title} (all parts)")
            } else {
                format!("{title} (no {})", without.join(", "))
            };
            device.post(
                &format!("media/songs/{song}/mixes"),
                &json!({"title": name, "split": split, "recipe": recipe, "replace": null}),
            )?
        }
    };
    Ok((text(&mix, "id").into(), text(&mix, "asset").into(), made))
}

/// Joins the backing track to the preset, but keeps a choice the player made.
fn link_song(device: &Device, preset: &str, song: &str, mix: &str) -> Result<String, String> {
    let links = device.get("media/song-links")?;
    let target = json!({"scope": "rig", "preset": {"kind": "rig", "id": preset}});
    if let Some(held) = list(&links, "links").iter().find(|l| l["target"] == target) {
        return Ok(if held["mix"]["mix"] == mix {
            "The preset already has this backing track.".into()
        } else {
            format!(
                "The preset keeps its other backing track, \"{}\". The player can change it in Oxidal.",
                text(held, "title")
            )
        });
    }
    device.post(
        "media/song-links",
        &json!({"expected": links["revision"], "target": target, "mix": {"source": song, "mix": mix}}),
    )?;
    Ok("Joined the backing track to the preset.".into())
}

fn save_sheet(device: &Device, sheet: &Value) -> Result<(String, String), String> {
    let (title, source) = (text(sheet, "title").trim(), text(sheet, "text").trim());
    if title.is_empty() || source.is_empty() {
        return Err("A chord_sheet needs a title and its text in ChordPro.".into());
    }
    let page = device.get("media/sheets")?;
    let rows = device.pages("media/sheets", "sheets")?;
    for row in rows.iter().filter(|r| r["title"] == title) {
        let held = device.get(&format!("media/sheets/{}", text(row, "id")))?;
        if text(&held, "source").trim() == source {
            crate::session::reused(device, "sheet", text(row, "id"))?;
            return Ok((
                text(row, "id").into(),
                "That chord sheet was already saved.".into(),
            ));
        }
    }
    let saved = device.post(
        "media/sheets",
        &json!({"expected": page["registry_revision"], "title": title, "format": "chordpro", "source": source}),
    )?;
    Ok((
        text(&saved["sheet"], "id").into(),
        format!("Saved the chord sheet \"{title}\"."),
    ))
}

fn link_sheet(device: &Device, target: Value, sheet: &str, what: &str) -> Result<String, String> {
    let links = device.get("media/sheets/links")?;
    if let Some(held) = list(&links, "links").iter().find(|l| l["target"] == target) {
        return Ok(if held["sheet"] == sheet {
            format!("The {what} already shows this chord sheet.")
        } else {
            format!("The {what} keeps its other chord sheet. The player can change it in Oxidal.")
        });
    }
    device.put(
        "media/sheets/links",
        &json!({"expected": links["registry_revision"], "target": target, "sheet": sheet}),
    )?;
    Ok(format!("Joined the chord sheet to the {what}."))
}
