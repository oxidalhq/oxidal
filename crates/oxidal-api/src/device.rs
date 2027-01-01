// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! HTTP bridge remains unprivileged. Only the allowlisted Unix helper can change networking.
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_device::{Command, NetworkState, Secret};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
async fn dispatch(shared: Arc<Shared>, command: Command) -> Response {
    if let Err(error) = command.validate() {
        return failure(StatusCode::UNPROCESSABLE_ENTITY, error);
    }
    let Some(path) = &shared.config.device_socket else {
        return if matches!(command, Command::Status {}) {
            Json(NetworkState {
                message: "Network administration is unavailable on this host".into(),
                ..Default::default()
            })
            .into_response()
        } else {
            failure(
                StatusCode::SERVICE_UNAVAILABLE,
                "Network administration is unavailable on this host",
            )
        };
    };
    let refresh_capabilities = matches!(&command, Command::Status {} | Command::Scan {});
    if matches!(
        &command,
        Command::Power { .. } | Command::RestartStorage { .. }
    ) && !shared.device_capabilities.guarded_power()
    {
        return failure(
            StatusCode::SERVICE_UNAVAILABLE,
            "Read device status and update the device service for guarded power controls",
        );
    }
    let new_network_action = matches!(
        &command,
        Command::Connect { .. }
            | Command::JoinOpen { .. }
            | Command::HotspotRadio { .. }
            | Command::Country { .. }
            | Command::RestartStorage { .. }
    );
    #[cfg(unix)]
    let result = oxidal_device::ipc::request(path, &command).await;
    #[cfg(not(unix))]
    let result: Result<oxidal_device::Reply, &str> = Err("Device service requires Linux");
    match result {
        Ok(reply) => match (reply.state, reply.error) {
            (Some(mut state), None) => {
                if state.available {
                    let capabilities = async {
                        if refresh_capabilities {
                            shared.device_capabilities.current(path).await
                        } else {
                            shared.device_capabilities.known()
                        }
                    };
                    // Older helpers leave public profile fields unset.
                    let ((), capabilities) =
                        tokio::join!(shared.network_details.enrich(&mut state), capabilities,);
                    match capabilities {
                        Ok(value) => {
                            state.capabilities = Some(value);
                            state.capabilities_message = None;
                        }
                        Err(error) => {
                            state.capabilities = None;
                            state.capabilities_message = Some(error.into());
                        }
                    }
                }
                ([(header::CACHE_CONTROL, "no-store")], Json(state)).into_response()
            }
            (_, Some(error)) if new_network_action && error == "Invalid device request" => failure(
                StatusCode::SERVICE_UNAVAILABLE,
                "Update the device service for this device change",
            ),
            (_, Some(error)) => failure(StatusCode::CONFLICT, &error),
            _ => failure(StatusCode::BAD_GATEWAY, "Invalid device response"),
        },
        Err(error) => failure(StatusCode::SERVICE_UNAVAILABLE, error),
    }
}
pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    dispatch(shared, Command::Status {}).await
}
pub(super) async fn command(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<Command>, JsonRejection>,
) -> Response {
    match body {
        // A password has its own request, which no other one can stand in for.
        Ok(Json(Command::WifiPassword { .. } | Command::SignInPassword {})) => {
            failure(StatusCode::BAD_REQUEST, "Invalid network command")
        }
        Ok(Json(command)) if matches!(command, Command::Status {} | Command::Scan {}) => {
            dispatch(shared, command).await
        }
        Ok(Json(command)) => {
            let result = tokio::spawn(async move {
                let Ok(_operation) = shared.audio_change.operation() else {
                    return failure(StatusCode::CONFLICT, crate::audio_change::BUSY);
                };
                let power = matches!(
                    command,
                    Command::Power { .. } | Command::RestartStorage { .. }
                );
                let response = dispatch(shared.clone(), command).await;
                if power && response.status().is_success() {
                    shared.audio_change.power_queued();
                }
                response
            })
            .await;
            result.unwrap_or_else(|_| {
                failure(StatusCode::SERVICE_UNAVAILABLE, "Device operation stopped")
            })
        }
        Err(_) => failure(StatusCode::BAD_REQUEST, "Invalid network command"),
    }
}

/// Which saved password the player wants to see.
#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum PasswordRequest {
    /// A saved Wi-Fi network or the hotspot.
    Wifi { uuid: String },
    /// Signing in to Oxidal in a browser.
    SignIn {},
}
#[derive(Debug, Serialize, Deserialize, JsonSchema)]
pub struct PasswordReply {
    #[schemars(with = "String")]
    pub password: Secret,
}
/// Show one saved password to the signed-in player. It is never cached or logged.
/// @see docs/device-service.md
pub(super) async fn password(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<PasswordRequest>, JsonRejection>,
) -> Response {
    let command = match body {
        Ok(Json(PasswordRequest::Wifi { uuid })) => Command::WifiPassword { uuid },
        Ok(Json(PasswordRequest::SignIn {})) => Command::SignInPassword {},
        Err(_) => return failure(StatusCode::BAD_REQUEST, "Invalid password request"),
    };
    if let Err(error) = command.validate() {
        return failure(StatusCode::UNPROCESSABLE_ENTITY, error);
    }
    let Some(path) = &shared.config.device_socket else {
        return failure(
            StatusCode::SERVICE_UNAVAILABLE,
            "Network administration is unavailable on this host",
        );
    };
    #[cfg(unix)]
    let result = oxidal_device::ipc::request(path, &command).await;
    #[cfg(not(unix))]
    let result: Result<oxidal_device::Reply, &str> = Err("Device service requires Linux");
    match result {
        Ok(reply) => match (reply.secret, reply.error) {
            (Some(password), None) => (
                [(header::CACHE_CONTROL, "no-store")],
                Json(PasswordReply { password }),
            )
                .into_response(),
            (_, Some(error)) if error == "Invalid device request" => failure(
                StatusCode::SERVICE_UNAVAILABLE,
                "Update the device service to show saved passwords",
            ),
            (_, Some(error)) => failure(StatusCode::CONFLICT, &error),
            _ => failure(StatusCode::BAD_GATEWAY, "Invalid device response"),
        },
        Err(error) => failure(StatusCode::SERVICE_UNAVAILABLE, error),
    }
}
