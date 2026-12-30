// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Songs, backing tracks, stems and dry takes from the player's computer. No audio goes
//! through the conversation: the tool opens an upload and gives a command with
//! a code that fits only that upload, and the program runs it where the file is.
//! @see docs/ai-assistants.md#send-a-song-from-your-computer
use crate::device::Device;
use serde_json::{Value, json};
use std::sync::Arc;

/// Makes the code that lets one upload be filled.
#[derive(Clone)]
pub struct UploadCode(pub Arc<dyn Fn(&str) -> String + Send + Sync>);
impl std::fmt::Debug for UploadCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("UploadCode")
    }
}

/// Bytes in one request. The web server takes at most 1 MiB.
const PIECE: u64 = 1_000_000;
const MOST: usize = 6;

fn text<'v>(v: &'v Value, key: &str) -> &'v str {
    v[key].as_str().unwrap_or("")
}
fn list<'v>(v: &'v Value, key: &str) -> &'v [Value] {
    v[key].as_array().map_or(&[], Vec::as_slice)
}
fn valid(id: &str) -> bool {
    id.len() == 26 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}
/// Sends the rest of a file. The names in capitals are for the program to fill
/// in, so nothing from a file name reaches the shell.
fn command(code: &str, offset: u64, size: u64) -> String {
    let (first, pieces) = (offset / PIECE, size.div_ceil(PIECE));
    format!(
        "n={first}; while [ $n -lt {pieces} ]; do dd if=\"FILE\" bs={PIECE} skip=$n count=1 2>/dev/null | curl -fsS -X PUT -H \"Authorization: Bearer {code}\" --data-binary @- \"ADDRESS?offset=$((n*{PIECE}))\" >/dev/null || break; n=$((n+1)); done; echo \"$n of {pieces} pieces sent\""
    )
}
/// What an upload has come to, and what to do about it.
fn describe(state: &Value, code: Option<&UploadCode>) -> Value {
    let id = text(state, "id");
    let import = &state["import"];
    let mut told = json!({"upload": id, "title": state["title"]});
    let (offset, size) = (
        state["offset"].as_u64().unwrap_or(0),
        state["size"].as_u64().unwrap_or(0),
    );
    match text(import, "state") {
        "receiving" if state["complete"] == true => told["state"] = "received".into(),
        "receiving" => {
            told["state"] = "waiting for the file".into();
            told["received_percent"] = json!(offset * 100 / size.max(1));
            if let Some(code) = code {
                told["command"] = command(&(code.0)(id), offset, size).into();
            }
        }
        "ready" => {
            told["state"] = "ready".into();
            told["id"] = import["asset"].clone();
        }
        "duplicate" => {
            told["state"] = "already in Oxidal".into();
            told["id"] = import["existing"].clone();
            told["existing_title"] = import["title"].clone();
        }
        "failed" => {
            told["state"] = "failed".into();
            told["reason"] = import["reason"].clone();
        }
        _ => told["state"] = "preparing".into(),
    }
    told
}

pub fn run(device: &Device, code: Option<&UploadCode>, args: &Value) -> Result<Value, String> {
    let given = |key: &str| !list(args, key).is_empty();
    match (given("files"), given("uploads"), given("stems")) {
        (true, false, false) => open(device, code, args),
        (false, true, false) => follow(device, code, args),
        (false, false, true) => join(device, args),
        _ => Err("Send one of files, to start; uploads, to see how far they are; or stems, to join uploaded parts into one song.".into()),
    }
}
fn open(device: &Device, code: Option<&UploadCode>, args: &Value) -> Result<Value, String> {
    let code = code.ok_or("This connection cannot send files. Connect through Settings, AI assistants, or add the song in the Player.")?;
    let files = list(args, "files");
    if files.len() > MOST {
        return Err(format!("Send at most {MOST} files at a time."));
    }
    let title = text(args, "title").trim();
    if !title.is_empty() && files.len() != 1 {
        return Err("A title goes with one file, or with stems when you join them. Several files are named after themselves.".into());
    }
    // Every file is checked first, so that a slip does not leave half of them open.
    for file in files {
        let name = text(file, "name").to_lowercase();
        if !(name.ends_with(".wav") || name.ends_with(".mp3")) || name.contains(['/', '\\']) {
            return Err("Give each file's own name, without folders, ending in .wav or .mp3. Convert other formats on the computer first.".into());
        }
        if file["bytes"].as_u64().is_none_or(|bytes| bytes == 0) {
            return Err(format!(
                "Give the exact size of {} in bytes.",
                text(file, "name")
            ));
        }
    }
    let mut uploads = Vec::new();
    for file in files {
        let name = text(file, "name");
        // A song is called after its file, so a title takes the file's place.
        let called = match name.rsplit_once('.') {
            Some((_, ending)) if !title.is_empty() => {
                format!("{}.{ending}", title.replace(['/', '\\'], "-"))
            }
            _ => name.to_owned(),
        };
        let request = json!({"name": called, "size": file["bytes"],
            "stem": file["stem"] == true, "dry": file["dry"] == true});
        match device.post("media/uploads", &request) {
            Ok(state) => uploads.push(describe(&state, Some(code))),
            Err(why) => {
                uploads.push(json!({"title": file["name"], "state": "refused", "reason": why}))
            }
        }
    }
    Ok(
        json!({"uploads": uploads, "next": "Run each command on the player's computer. Put the path of the file for FILE, and for ADDRESS the address of Oxidal in this program's settings, which ends in /mcp. The code in a command fits only its own file. Then call send_song with the upload IDs. If a command stops early, that call gives one that continues."}),
    )
}
fn follow(device: &Device, code: Option<&UploadCode>, args: &Value) -> Result<Value, String> {
    let mut uploads = Vec::new();
    for id in list(args, "uploads").iter().take(MOST) {
        let id = id
            .as_str()
            .filter(|id| valid(id))
            .ok_or("Use the upload IDs that send_song gave.")?;
        let mut state = device.get(&format!("media/uploads/{id}"))?;
        if args["copy"] == true && state["import"]["state"] == "duplicate" {
            state = device.post(
                &format!("media/uploads/{id}/import"),
                &json!({"copy": true}),
            )?;
        }
        uploads.push(describe(&state, code));
    }
    let any = |state: &str| uploads.iter().any(|u| u["state"] == state);
    let next = if any("waiting for the file") {
        "Run the command that continues each unfinished file."
    } else if any("preparing") {
        "Oxidal is preparing it. Call again in a few seconds."
    } else if any("already in Oxidal") {
        "The same file is already there. Use that one. Send copy:true only if the player wants it twice."
    } else if any("received") {
        "Join the parts with stems and a title."
    } else {
        "A song's ID is for prepare_song, arrange and timeline. A dry take's ID is the recording for listen, tone and audition."
    };
    Ok(json!({"uploads": uploads, "next": next}))
}
fn join(device: &Device, args: &Value) -> Result<Value, String> {
    let title = text(args, "title").trim();
    if title.is_empty() {
        return Err("Give the song a title.".into());
    }
    let stems: Vec<Value> = list(args, "stems")
        .iter()
        .map(|stem| json!({"role": stem["part"], "upload": stem["upload"]}))
        .collect();
    let song = device.post(
        "media/songs/import-stems",
        &json!({"title": title, "stems": stems}),
    )?;
    Ok(
        json!({"song": song["id"], "title": song["title"], "next": "The parts are already separate, so prepare_song makes a backing track without splitting."}),
    )
}
