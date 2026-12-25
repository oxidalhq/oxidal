// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Preparation and rollback for a Native-to-Mixed audio handoff.
use crate::{Shared, failure};
use axum::{
    Json,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use oxidal_audio::lifecycle::{AudioAction, AudioCommand, AudioPhase};
use std::{sync::Arc, time::Duration};

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct WorkingRigHandoff {
    session: String,
    expected_revision: u64,
    revision: String,
}

/// Swap audio owners only after the mixed worker can prepare the edited rig.
/// @see docs/audio.md#live-nam-audition-and-offline-copies
pub(super) async fn use_working_rig(
    State(shared): State<Arc<Shared>>,
    Json(request): Json<WorkingRigHandoff>,
) -> Response {
    match tokio::spawn(handoff_working_rig(shared, request)).await {
        Ok(Ok(state)) => Json(state).into_response(),
        Ok(Err(reason)) => failure(StatusCode::CONFLICT, &reason),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Working rig handoff failed",
        ),
    }
}

async fn handoff_working_rig(
    shared: Arc<Shared>,
    request: WorkingRigHandoff,
) -> Result<oxidal_engine::protocol::RigAudioState, String> {
    use oxidal_engine::protocol::{
        RigAudioAction, RigAudioCommand, StartRig, WorkingRigCheck, WorkingRigHistory,
    };
    use oxidal_presets::{
        BundleStore, CatalogStore, LibraryKind,
        manifest::{NodeKind, ProcessingRole},
    };
    let _recall = shared.set_recall.lock().await;
    let opening = shared.playback.snapshot();
    if opening.phase != AudioPhase::Running
        || opening.session != request.session
        || opening.revision != request.expected_revision
    {
        return Err("The native sound changed. Open Add again.".into());
    }
    let config = opening.configured.ok_or("No sounding native preset")?;
    let snapshot = opening
        .rig_snapshot
        .ok_or("Prepare the native sound first")?;
    let root = shared.config.preset_dir.clone();
    let target = request.revision;
    let revision = target.clone();
    let source = config.preset_id.clone();
    let sha256 = snapshot.sha256.clone();
    let history = snapshot.history;
    let history = tokio::task::spawn_blocking(move || {
        let catalog = CatalogStore::open(root.clone()).map_err(|error| error.to_string())?;
        if catalog
            .working_source(LibraryKind::Rig, &revision)
            .map_err(|error| error.to_string())?
            != Some(&source)
        {
            return Err("This working rig belongs to a different native preset".into());
        }
        let manifest = BundleStore::new(root.join("bundles"))
            .manifest(&revision)
            .map_err(|error| error.to_string())?;
        let node = manifest
            .oxidal
            .as_ref()
            .and_then(|host| {
                host.graph.nodes.iter().find(|node| {
                    node.kind == NodeKind::Tone3000
                        && manifest.tone3000.instances.iter().any(|instance| {
                            node.instance.as_ref() == Some(&instance.id)
                                && instance.processing_role.unwrap_or(ProcessingRole::Whole)
                                    == ProcessingRole::Whole
                                && manifest.resources.iter().any(|resource| {
                                    resource.id == instance.preset && resource.sha256 == sha256
                                })
                        })
                })
            })
            .ok_or("This working rig does not contain the prepared native sound")?;
        Ok::<_, String>(history.map(|receipt| WorkingRigHistory {
            node: node.id.clone(),
            snapshot: sha256,
            receipt,
        }))
    })
    .await
    .map_err(|_| "Working rig check failed")??;
    let settings = StartRig {
        active_position: 0,
        revision: target.clone(),
        stream: config.stream,
        recall: None,
        prepared: vec![],
        midi: None,
    };
    settings.validate()?;
    let mut check = WorkingRigCheck { settings, history };
    check.settings.recall = shared.rig_playback.check_rig(&check).await?;
    let settings = check.settings;
    let stopped = shared
        .playback
        .dispatch(AudioCommand {
            session: request.session,
            expected_revision: request.expected_revision,
            action: AudioAction::ReleaseForRig {
                sha256: snapshot.sha256,
            },
        })
        .await?;
    let mut updates = shared.rig_playback.subscribe();
    let outcome = async {
        let current = shared.rig_playback.snapshot();
        shared
            .rig_playback
            .dispatch(RigAudioCommand {
                session: current.session,
                expected_revision: current.revision,
                action: RigAudioAction::Start {
                    settings: Box::new(settings),
                },
            })
            .await?;
        tokio::time::timeout(Duration::from_secs(65), async {
            loop {
                let state = updates.borrow_and_update().clone();
                if state
                    .configured
                    .as_ref()
                    .is_none_or(|s| s.revision != target)
                {
                    return Err("The working rig was replaced while opening".into());
                }
                match state.phase {
                    AudioPhase::Running => return Ok(state),
                    AudioPhase::Starting => {}
                    _ => {
                        return Err(state
                            .error
                            .unwrap_or_else(|| "The working rig did not start".into()));
                    }
                }
                updates
                    .changed()
                    .await
                    .map_err(|_| "The mixed audio owner stopped")?;
            }
        })
        .await
        .map_err(|_| "The working rig did not finish opening".to_owned())?
    }
    .await;
    match outcome {
        Ok(state) => Ok(state),
        Err(error) => {
            let candidate = shared.rig_playback.snapshot();
            if candidate.device_owned
                && candidate.phase == AudioPhase::Starting
                && candidate
                    .configured
                    .as_ref()
                    .is_some_and(|s| s.revision == target)
            {
                let _ = shared
                    .rig_playback
                    .dispatch(RigAudioCommand {
                        session: candidate.session,
                        expected_revision: candidate.revision,
                        action: RigAudioAction::Stop,
                    })
                    .await;
            }
            match shared
                .playback
                .dispatch(AudioCommand {
                    session: stopped.session,
                    expected_revision: stopped.revision,
                    action: AudioAction::Resume,
                })
                .await
            {
                Ok(_) => Err(format!("{error}. The previous sound resumed.")),
                Err(reason) => Err(format!(
                    "{error}. Could not resume the previous sound: {reason}"
                )),
            }
        }
    }
}
