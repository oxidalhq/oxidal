// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use oxidal_presets::ModelStore;
use std::collections::BTreeSet;
#[test]
fn formats_and_search_are_filtered_before_bounded_metadata_pages() {
    let root = std::env::temp_dir().join(format!("oxidal-model-library-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let store = ModelStore::new(root.clone());
    let nam = br#"{"architecture":"Linear","weights":[1]}"#;
    let wav = b"RIFF\x04\x00\x00\x00WAVE";
    for i in 0..70 {
        store.stage_local(&format!("Amp {i}.nam"), nam).unwrap();
        store.stage_local(&format!("Cab {i}.wav"), wav).unwrap();
    }
    let (first, next) = store.filtered_page(None, true, Some("ir"), "").unwrap();
    assert_eq!(first.len(), 64);
    assert_eq!(first[0].1.name, "Cab 0.wav");
    assert_eq!(first[2].1.name, "Cab 2.wav");
    assert_eq!(first[63].1.name, "Cab 63.wav");
    assert!(first.iter().all(|(_, a)| a.format == "ir"));
    let (second, end) = store
        .filtered_page(next.as_deref(), true, Some("ir"), "")
        .unwrap();
    assert_eq!(second.len(), 6);
    assert_eq!(second[0].1.name, "Cab 64.wav");
    assert!(end.is_none());
    let all = first
        .iter()
        .chain(&second)
        .map(|(id, _)| id)
        .collect::<BTreeSet<_>>();
    assert_eq!(all.len(), 70);
    let found = store
        .filtered_page(None, true, Some("ir"), "CAB 69.WAV")
        .unwrap();
    assert_eq!(found.0.len(), 1);
    assert_eq!(found.0[0].1.name, "Cab 69.wav");
    assert!(
        store
            .filtered_page(None, true, Some("nam"), "Cab")
            .unwrap()
            .0
            .is_empty()
    );
    assert!(store.filtered_page(None, true, Some("wrong"), "").is_err());
    let (folder_id, _) = store
        .stage_local_in_folder("Studio.wav", Some("My IRs/Studio cabs"), wav)
        .unwrap();
    let folder = store
        .filtered_page(None, true, Some("ir"), "STUDIO CABS")
        .unwrap();
    assert_eq!(folder.0.len(), 1);
    assert_eq!(folder.0[0].0, folder_id);
    assert_eq!(folder.0[0].1.tone["oxidal_folder"], "My IRs/Studio cabs");
    assert!(
        store
            .stage_local_in_folder("bad.wav", Some("../escape"), wav)
            .is_err()
    );
    assert!(
        store
            .filtered_page(None, true, None, &"x".repeat(257))
            .is_err()
    );
    // Listing must not read GB-sized model payloads: corrupt a payload while
    // keeping its signed-by-hash metadata intact; playback read still rejects it.
    let id = &found.0[0].0;
    std::fs::write(root.join(id).join("model.wav"), b"corrupt").unwrap();
    assert_eq!(
        store
            .filtered_page(None, true, Some("ir"), "Cab 69.wav")
            .unwrap()
            .0
            .len(),
        1
    );
    assert!(store.read(id).is_err());
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn folders_move_files_without_changing_their_identity() {
    use oxidal_presets::{FolderEdit, Place};
    let root = std::env::temp_dir().join(format!("oxidal-model-folders-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let store = ModelStore::new(root.join("audition-models"));
    let wav = b"RIFF\x04\x00\x00\x00WAVE";
    let a = store
        .stage_local_in_folder("A57.wav", Some("Pack/44.1 kHz/57"), wav)
        .unwrap()
        .0;
    let b = store
        .stage_local_in_folder(
            "B57.wav",
            Some("Pack/44.1 kHz/57"),
            b"RIFF\x05\x00\x00\x00WAVEb",
        )
        .unwrap()
        .0;
    let c = store
        .stage_local_in_folder(
            "C121.wav",
            Some("Pack/44.1 kHz/121"),
            b"RIFF\x05\x00\x00\x00WAVEc",
        )
        .unwrap()
        .0;
    let place = |folder: &str| Place {
        folder: Some(folder.into()),
        gear: None,
    };
    let names = |folder: &str| {
        store
            .filtered_page_in(None, true, Some("ir"), "", &place(folder))
            .unwrap()
            .0
            .into_iter()
            .map(|(id, _)| id)
            .collect::<Vec<_>>()
    };
    assert_eq!(names("Pack/44.1 kHz/57"), vec![a.clone(), b.clone()]);
    // Rename the pack's tidy-up level: everything inside moves with it.
    store
        .edit_folders(&FolderEdit::Rename {
            from: "Pack/44.1 kHz".into(),
            to: "MZero 69".into(),
        })
        .unwrap();
    assert_eq!(names("MZero 69/57"), vec![a.clone(), b.clone()]);
    assert_eq!(names("MZero 69/121"), vec![c.clone()]);
    assert!(names("Pack/44.1 kHz/57").is_empty());
    // A file keeps its identity wherever it is shown.
    assert!(store.metadata(&a).is_ok());
    store
        .edit_folders(&FolderEdit::Create {
            path: "Favourites".into(),
        })
        .unwrap();
    store
        .edit_folders(&FolderEdit::Move {
            ids: vec![b.clone()],
            path: "Favourites".into(),
        })
        .unwrap();
    assert_eq!(names("Favourites"), vec![b.clone()]);
    let counts = store.folder_counts(Some("ir"), true).unwrap();
    let count = |path: &str| counts.iter().find(|c| c.path == path).map(|c| c.files);
    assert_eq!(count("Favourites"), Some(1));
    assert_eq!(count("MZero 69/57"), Some(1));
    // Deleting a folder moves what it held up one level.
    store
        .edit_folders(&FolderEdit::Delete {
            path: "MZero 69/121".into(),
        })
        .unwrap();
    assert_eq!(names("MZero 69"), vec![c.clone()]);
    // A folder cannot move inside itself, and paths stay relative.
    assert!(
        store
            .edit_folders(&FolderEdit::Rename {
                from: "MZero 69".into(),
                to: "MZero 69/inner".into(),
            })
            .is_err()
    );
    assert!(
        store
            .edit_folders(&FolderEdit::Create {
                path: "../escape".into(),
            })
            .is_err()
    );
    std::fs::remove_dir_all(root).unwrap();
}
