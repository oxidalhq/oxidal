// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Short playing instructions. Separate revisions keep canvas autosaves independent.
//! @see docs/interface.md
use super::*;
use std::collections::BTreeMap;

#[derive(Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SceneNotes {
    pub revision: String,
    /// Scene ID to personal note. Missing IDs use the factory cue.
    pub notes: BTreeMap<String, String>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SceneNotesUpdate {
    pub expected: String,
    pub scene: String,
    /// Omit to restore the factory cue.
    pub text: Option<String>,
}

fn load(path: &FsPath) -> Result<SceneNotes, NotesError> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| NotesError::Damaged),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(SceneNotes::default()),
        Err(_) => Err(NotesError::Storage),
    }
}

fn path(presets: &FsPath, revision: &str) -> Result<PathBuf, NotesError> {
    let id = identity(presets, revision)?;
    Ok(folder(presets).join(format!("{id}.scenes.json")))
}

fn save(path: &FsPath, update: SceneNotesUpdate) -> Result<SceneNotes, NotesError> {
    let mut saved = load(path)?;
    if saved.revision != update.expected {
        return Err(NotesError::Stale);
    }
    if !safe_id(&update.scene, 128) {
        return Err(NotesError::Invalid("Invalid scene ID"));
    }
    if let Some(text) = update.text {
        let text = text.trim();
        if text.is_empty() || text.chars().count() > 80 || text.chars().any(char::is_control) {
            return Err(NotesError::Invalid("Use one line of up to 80 characters"));
        }
        saved.notes.insert(update.scene, text.to_owned());
        if saved.notes.len() > 100 {
            return Err(NotesError::Invalid("This preset has too many scene notes"));
        }
    } else {
        saved.notes.remove(&update.scene);
    }
    saved.revision = next_revision();
    fs::create_dir_all(path.parent().ok_or(NotesError::Storage)?)
        .map_err(|_| NotesError::Storage)?;
    let bytes = serde_json::to_vec(&saved).map_err(|_| NotesError::Storage)?;
    write_atomic(path, &bytes).map_err(|_| NotesError::Storage)?;
    Ok(saved)
}

pub(crate) async fn view(
    State(shared): State<Arc<Shared>>,
    Path(revision): Path<String>,
) -> Response {
    view_notes(shared, revision, |p, r| load(&path(p, r)?)).await
}
pub(crate) async fn update(
    State(shared): State<Arc<Shared>>,
    Path(revision): Path<String>,
    body: Result<Json<SceneNotesUpdate>, JsonRejection>,
) -> Response {
    update_notes(shared, revision, body, |p, r, u| save(&path(p, r)?, u)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restore_only_one_scene_and_reject_stale_edits() {
        let dir = std::env::temp_dir().join(format!("oxidal-scene-notes-{}", next_revision()));
        let file = dir.join("notes.json");
        let edit = |expected: &str, scene: &str, text: Option<&str>| {
            save(
                &file,
                SceneNotesUpdate {
                    expected: expected.into(),
                    scene: scene.into(),
                    text: text.map(String::from),
                },
            )
        };
        assert!(load(&file).unwrap().notes.is_empty());
        for bad in [" ", "a\nb", &"x".repeat(81)] {
            assert!(matches!(
                edit("", "a", Some(bad)),
                Err(NotesError::Invalid(_))
            ));
        }
        let first = edit("", "a", Some(" Soft ")).unwrap();
        assert_eq!(first.notes["a"], "Soft");
        let second = edit(&first.revision, "b", Some("Slide")).unwrap();
        assert!(matches!(
            edit(&first.revision, "a", None),
            Err(NotesError::Stale)
        ));
        edit(&second.revision, "a", None).unwrap();
        let remaining = load(&file).unwrap().notes;
        fs::remove_dir_all(dir).unwrap();
        assert_eq!(remaining, BTreeMap::from([("b".into(), "Slide".into())]));
    }
}
