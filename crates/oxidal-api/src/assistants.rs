// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! AI assistants: programs such as Claude Code or Codex that may use this
//! device over the network. Off until the player turns it on. Each program has
//! its own key and access; only a digest of the key is stored.
//! @see docs/ai-assistants.md
use crate::{Shared, failure};
use axum::{
    Json, Router,
    body::{Body, Bytes},
    extract::{DefaultBodyLimit, RawQuery, State, rejection::JsonRejection},
    http::{HeaderMap, Request, StatusCode, header},
    response::{IntoResponse, Response},
    routing::post,
};
use oxidal_mcp::{Access, Setup, Tools, UploadCode, respond, skill_archive};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    io::Write,
    path::PathBuf,
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};
use tower::ServiceExt;

const MOST: usize = 20;
const LARGEST_REPLY: usize = 64 * 1024 * 1024;
/// Rendering a preset to measure it takes the longest.
const SLOWEST: Duration = Duration::from_secs(90);
/// How often a new "last used" time is written to storage.
const USED_EVERY_MS: u64 = 10 * 60 * 1000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum AssistantProgram {
    Claude,
    Codex,
    /// Any other program that speaks MCP over HTTP.
    Other,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum AssistantAccess {
    /// Reads presets and gear.
    Look,
    /// Also saves presets.
    Create,
    /// Also changes what is playing.
    Play,
}
impl From<AssistantAccess> for Access {
    fn from(access: AssistantAccess) -> Self {
        match access {
            AssistantAccess::Look => Self::Look,
            AssistantAccess::Create => Self::Create,
            AssistantAccess::Play => Self::Play,
        }
    }
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Assistant {
    pub id: String,
    pub name: String,
    pub program: AssistantProgram,
    pub access: AssistantAccess,
    pub last_used_ms: Option<u64>,
}
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AssistantsState {
    pub enabled: bool,
    pub assistants: Vec<Assistant>,
    /// Only in the answer to `add`: the new key, which cannot be read again.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum AssistantsCommand {
    Enable {
        on: bool,
    },
    Add {
        name: String,
        program: AssistantProgram,
        access: AssistantAccess,
    },
    Remove {
        id: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Held {
    #[serde(flatten)]
    assistant: Assistant,
    sha256: String,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct File {
    enabled: bool,
    held: Vec<Held>,
}
#[derive(Debug)]
pub(crate) struct Store {
    path: PathBuf,
    value: Mutex<File>,
}

fn random() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).map_err(|_| "No random numbers are available")?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
fn digest(key: &str) -> String {
    Sha256::digest(key)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

impl Store {
    /// A missing or damaged file means off, with no keys.
    pub(crate) fn load(path: PathBuf) -> Self {
        let value = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self {
            path,
            value: Mutex::new(value),
        }
    }
    fn write(&self, file: &File) -> Result<(), String> {
        let bytes = serde_json::to_vec(file).map_err(|e| e.to_string())?;
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let next = self.path.with_extension("tmp");
        let mut out = std::fs::File::create(&next).map_err(|e| e.to_string())?;
        out.write_all(&bytes)
            .and_then(|()| out.sync_all())
            .and_then(|()| std::fs::rename(&next, &self.path))
            .map_err(|e| e.to_string())
    }
    fn state(&self) -> AssistantsState {
        let file = self.value.lock().unwrap_or_else(PoisonError::into_inner);
        AssistantsState {
            enabled: file.enabled,
            assistants: file.held.iter().map(|h| h.assistant.clone()).collect(),
            key: None,
        }
    }
    fn change(&self, command: AssistantsCommand) -> Result<AssistantsState, (StatusCode, String)> {
        let refuse = |why: &str| (StatusCode::UNPROCESSABLE_ENTITY, why.to_owned());
        let broken = |why: String| (StatusCode::INTERNAL_SERVER_ERROR, why);
        let mut key = None;
        {
            let mut held = self.value.lock().unwrap_or_else(PoisonError::into_inner);
            let mut next = held.clone();
            match command {
                AssistantsCommand::Enable { on } => next.enabled = on,
                AssistantsCommand::Add {
                    name,
                    program,
                    access,
                } => {
                    let name = name.trim().to_owned();
                    if !(1..=40).contains(&name.chars().count())
                        || name.chars().any(char::is_control)
                    {
                        return Err(refuse("Use a name of 1 to 40 characters"));
                    }
                    if next.held.len() >= MOST {
                        return Err(refuse("There are already 20 assistants. Remove one first."));
                    }
                    let made = format!("oxidal_{}", random().map_err(broken)?);
                    next.held.push(Held {
                        assistant: Assistant {
                            id: random().map_err(broken)?[..16].to_owned(),
                            name,
                            program,
                            access,
                            last_used_ms: None,
                        },
                        sha256: digest(&made),
                    });
                    key = Some(made);
                }
                AssistantsCommand::Remove { id } => next.held.retain(|h| h.assistant.id != id),
            }
            self.write(&next).map_err(broken)?;
            *held = next;
        }
        Ok(AssistantsState {
            key,
            ..self.state()
        })
    }
    /// What the key in these headers may do, while assistants are allowed.
    fn allowed(&self, headers: &HeaderMap) -> Option<(AssistantAccess, u64)> {
        let key = headers
            .get(header::AUTHORIZATION)?
            .to_str()
            .ok()?
            .strip_prefix("Bearer ")?;
        let given = digest(key.trim());
        let mut file = self.value.lock().unwrap_or_else(PoisonError::into_inner);
        if !file.enabled {
            return None;
        }
        let held = file.held.iter_mut().find(|h| h.sha256 == given)?;
        let id = u64::from_str_radix(&held.assistant.id, 16).ok()?;
        let (now, access) = (now_ms(), held.assistant.access);
        let due = held
            .assistant
            .last_used_ms
            .is_none_or(|was| now.saturating_sub(was) > USED_EVERY_MS);
        held.assistant.last_used_ms = Some(now);
        if due {
            // Only the time is lost if this fails.
            let _ = self.write(&file);
        }
        Some((access, id))
    }
}

pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(shared.assistants.state()),
    )
        .into_response()
}
pub(super) async fn update(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<AssistantsCommand>, JsonRejection>,
) -> Response {
    let Ok(Json(command)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid assistant change");
    };
    let store = shared.assistants.clone();
    match tokio::task::spawn_blocking(move || store.change(command)).await {
        Ok(Ok(state)) => ([(header::CACHE_CONTROL, "no-store")], Json(state)).into_response(),
        Ok(Err((status, why))) => failure(status, &why),
        Err(_) => failure(StatusCode::INTERNAL_SERVER_ERROR, "Assistant task failed"),
    }
}

#[derive(Clone)]
struct Connection {
    store: Arc<Store>,
    tools: Arc<Mutex<BTreeMap<u64, Tools>>>,
    setup: Setup,
    api: Router,
    /// Signs the codes for uploads. New at every start, as are the uploads.
    secret: Arc<str>,
}
impl Connection {
    /// The code with which a program's own computer fills one upload, so that
    /// the program never has to put its key in a command.
    fn code(&self, assistant: u64, upload: &str) -> String {
        let proof = digest(&format!("{}|{assistant:016x}|{upload}", self.secret));
        format!("upload_{upload}_{assistant:016x}_{proof}")
    }
    /// The upload that this code fills, while its program may still create.
    fn upload(&self, headers: &HeaderMap) -> Option<String> {
        let given = headers
            .get(header::AUTHORIZATION)?
            .to_str()
            .ok()?
            .strip_prefix("Bearer ")?;
        let mut parts = given.strip_prefix("upload_")?.split('_');
        let (upload, assistant) = (parts.next()?, parts.next()?);
        let id = u64::from_str_radix(assistant, 16).ok()?;
        let state = self.store.state();
        let may = state.enabled
            && state
                .assistants
                .iter()
                .any(|a| a.id == assistant && a.access != AssistantAccess::Look);
        (may && crate::media::valid_id(upload) && digest(given) == digest(&self.code(id, upload)))
            .then(|| upload.to_owned())
    }
}
/// `/mcp`, where the programs connect. `api` is the server's own API, which
/// the tools call directly.
pub(super) fn connection(store: Arc<Store>, preset_dir: &std::path::Path, api: Router) -> Router {
    let uploads = api.clone();
    let direct = move |method: &str, path: &str, body: Option<String>| {
        let request = Request::builder()
            .method(method)
            .uri(path)
            .header(header::CONTENT_TYPE, "application/json")
            .body(body.map_or_else(Body::empty, Body::from))
            .map_err(|e| e.to_string())?;
        let api = api.clone();
        let answer = async move {
            let Ok(reply) = api.oneshot(request).await;
            let status = reply.status().as_u16();
            let body = axum::body::to_bytes(reply.into_body(), LARGEST_REPLY)
                .await
                .map_err(|e| e.to_string())?;
            Ok((status, String::from_utf8_lossy(&body).into_owned()))
        };
        // Tools run on a blocking thread, so waiting here holds up nothing else.
        tokio::runtime::Handle::current()
            .block_on(async { tokio::time::timeout(SLOWEST, answer).await })
            .map_err(|_| "Oxidal took too long to answer".to_owned())?
    };
    let setup = Setup {
        direct: Some(Arc::new(direct)),
        taste: preset_dir.join("ai-taste.md"),
        models: Some(preset_dir.join("audition-models")),
    };
    Router::new()
        .route("/mcp", post(message).get(skill).put(piece))
        .layer(DefaultBodyLimit::max(1024 * 1024))
        .with_state(Connection {
            store,
            tools: Arc::new(Mutex::new(BTreeMap::new())),
            setup,
            api: uploads,
            // Without random numbers no code is ever right.
            secret: random().unwrap_or_default().into(),
        })
}
/// `/mcp?skill`: the skill for programs that read skills, to unpack on the player's
/// computer. It holds no private data and asks for no key, so the command on
/// the settings page can be used again after an update. It is here because the
/// web server asks for the browser password everywhere else.
async fn skill(State(connection): State<Connection>, RawQuery(query): RawQuery) -> Response {
    if query.as_deref() != Some("skill") {
        // Programs ask here for a stream of messages, which Oxidal has none of.
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    if !connection.store.state().enabled {
        return (
            StatusCode::FORBIDDEN,
            "Turn on Allow AI assistants in Oxidal: Settings, AI assistants.",
        )
            .into_response();
    }
    (
        [
            (header::CONTENT_TYPE, "application/x-tar"),
            (header::CACHE_CONTROL, "no-store"),
        ],
        skill_archive(),
    )
        .into_response()
}
/// `PUT /mcp?offset=…`: the next piece of a song that `send_song` opened.
async fn piece(
    State(connection): State<Connection>,
    RawQuery(query): RawQuery,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some(upload) = connection
        .upload(&headers)
        .filter(|_| !connection.secret.is_empty())
    else {
        return (
            StatusCode::UNAUTHORIZED,
            "This code does not fit an open upload. Ask Oxidal for a new one with send_song.",
        )
            .into_response();
    };
    let offset = query
        .as_deref()
        .and_then(|q| q.strip_prefix("offset="))
        .and_then(|n| n.parse::<u64>().ok());
    let Some(offset) = offset else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let request = Request::put(format!("/api/v1/media/uploads/{upload}?offset={offset}"))
        .header(header::CONTENT_TYPE, "application/octet-stream")
        .body(Body::from(body));
    match request {
        Ok(request) => {
            let Ok(reply) = connection.api.oneshot(request).await;
            reply.into_response()
        }
        Err(_) => StatusCode::BAD_REQUEST.into_response(),
    }
}
async fn message(
    State(connection): State<Connection>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some((access, id)) = connection.store.allowed(&headers) else {
        return (
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, "Bearer")],
            "This needs a key from Oxidal: Settings, AI assistants.",
        )
            .into_response();
    };
    let message = match serde_json::from_slice::<serde_json::Value>(&body) {
        Ok(message) if message.is_object() => message,
        _ => return StatusCode::BAD_REQUEST.into_response(),
    };
    // Requests take turns, so that one program's edit is whole before the next.
    // A loudness check only waits and reads for up to a minute: it gets its own
    // tools, or nobody could turn a knob meanwhile.
    let waits = message["params"]["name"] == "check_preset";
    let codes = {
        let connection = connection.clone();
        UploadCode(Arc::new(move |upload| connection.code(id, upload)))
    };
    let reply = tokio::task::spawn_blocking(move || {
        if waits {
            return respond(&mut Tools::new(access.into(), connection.setup), &message);
        }
        let mut tools = connection
            .tools
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let state = connection.store.state();
        tools.retain(|key, _| {
            state
                .assistants
                .iter()
                .any(|assistant| u64::from_str_radix(&assistant.id, 16) == Ok(*key))
        });
        if !state.enabled
            || !state
                .assistants
                .iter()
                .any(|a| u64::from_str_radix(&a.id, 16) == Ok(id))
        {
            return None;
        }
        let current = tools.entry(id).or_insert_with(|| {
            Tools::for_assistant(access.into(), connection.setup, id).with_upload_codes(codes)
        });
        respond(current, &message)
    })
    .await;
    match reply {
        Ok(Some(reply)) => Json(reply).into_response(),
        Ok(None) => StatusCode::ACCEPTED.into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}
