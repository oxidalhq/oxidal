// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Loading a backup: receive the file in pieces, check it, show what it would
//! add, and load it once the player agrees. One load is open at a time and it
//! belongs to the unit, not to a browser tab, so another tab can continue it.
//! @see docs/library.md#load-a-backup
use super::{
    check::{self, RestoreReview, RestoreSettings, Watch},
    contents::Layout,
    join::{self, Journal, Unit},
};
use crate::{Shared, failure, media, media_api::no_store};
use axum::{
    Json,
    body::Bytes,
    extract::{
        Path, Query, State,
        rejection::{BytesRejection, JsonRejection},
    },
    http::StatusCode,
    response::{IntoResponse, Response},
};
use oxidal_control::{Action, Command, MappingFile};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{Seek, SeekFrom, Write},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};

/// A load nobody touches for this long is removed, so it does not keep space.
const IDLE: Duration = Duration::from_secs(60 * 60);
/// Largest accepted backup.
const FILE_LIMIT: u64 = 512 * 1024 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum RestorePhase {
    /// The file is still arriving.
    Receiving,
    /// Its content is being checked and unpacked. Nothing has changed yet.
    Checking,
    /// The review waits for the player.
    Ready,
    /// The library is being added to. This finishes, even after a power cut.
    Restoring,
    Done,
    /// The file cannot be used, or the load stopped. `reason` says why.
    Refused,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RestoreState {
    pub id: String,
    /// The file's name on the sending device.
    pub name: String,
    pub bytes: u64,
    /// Bytes confirmed; the next piece starts here.
    pub received: u64,
    pub phase: RestorePhase,
    /// Bytes checked so far, of `check_bytes`.
    pub checked: u64,
    pub check_bytes: u64,
    pub review: Option<RestoreReview>,
    pub reason: Option<String>,
}

/// The one load this unit has open.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RestoreStatus {
    pub restore: Option<RestoreState>,
    /// An earlier load was confirmed but could not finish at start-up.
    pub unfinished: bool,
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RestoreRequest {
    pub name: String,
    pub bytes: u64,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PieceQuery {
    offset: u64,
}

#[derive(Debug)]
struct Session {
    state: RestoreState,
    touched: Instant,
    writing: bool,
    watch: Arc<Watch>,
    journal: Option<Journal>,
}

impl Session {
    fn view(&self) -> RestoreState {
        let mut state = self.state.clone();
        let read = |value: &AtomicU64| value.load(Ordering::Relaxed);
        state.checked = read(&self.watch.done);
        state.check_bytes = read(&self.watch.total);
        state
    }
    /// Work is running that must end before the files may be removed.
    fn busy(&self) -> bool {
        self.writing
            || matches!(
                self.state.phase,
                RestorePhase::Checking | RestorePhase::Restoring
            )
    }
    fn over(&self) -> bool {
        matches!(self.state.phase, RestorePhase::Done | RestorePhase::Refused)
    }
}

#[derive(Debug, Default)]
pub(crate) struct Loads(Mutex<Option<Session>>);

impl Loads {
    fn open(&self) -> MutexGuard<'_, Option<Session>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    /// Changes the load `id`, if it is still the open one.
    fn change<T>(&self, id: &str, change: impl FnOnce(&mut Session) -> T) -> Option<T> {
        self.open()
            .as_mut()
            .filter(|session| session.state.id == id)
            .map(|session| {
                session.touched = Instant::now();
                change(session)
            })
    }
    fn view(&self, id: &str) -> Option<RestoreState> {
        self.open()
            .as_ref()
            .filter(|session| session.state.id == id)
            .map(Session::view)
    }
}

const GONE: &str = "This load is no longer open. Nothing changed. Choose the file again.";

fn layout(shared: &Shared) -> Result<Layout, &'static str> {
    Layout::new(&shared.config, shared.media.is_ok())
}

fn status(shared: &Shared) -> RestoreStatus {
    let restore = shared.loads.open().as_ref().map(Session::view);
    let unfinished = restore
        .as_ref()
        .is_none_or(|r| r.phase == RestorePhase::Refused)
        && layout(shared).is_ok_and(|layout| layout.journal().exists());
    RestoreStatus {
        restore,
        unfinished,
    }
}

pub(crate) async fn read(State(shared): State<Arc<Shared>>) -> Response {
    no_store(StatusCode::OK, status(&shared))
}

pub(crate) async fn create(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<RestoreRequest>, JsonRejection>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let Ok(Json(request)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Send the file name and size");
    };
    if request.bytes == 0 || request.bytes > FILE_LIMIT || request.name.len() > 1024 {
        return failure(StatusCode::PAYLOAD_TOO_LARGE, "Choose an Oxidal backup");
    }
    let layout = match layout(&shared) {
        Ok(layout) => layout,
        Err(reason) => return failure(StatusCode::SERVICE_UNAVAILABLE, reason),
    };
    let name: String = request
        .name
        .chars()
        .filter(|c| !c.is_control())
        .take(200)
        .collect();
    let id = media::new_id();
    let state = RestoreState {
        id: id.clone(),
        name,
        bytes: request.bytes,
        received: 0,
        phase: RestorePhase::Receiving,
        checked: 0,
        check_bytes: 0,
        review: None,
        reason: None,
    };
    {
        let mut open = shared.loads.open();
        match open.as_ref() {
            Some(session) if !session.over() => {
                let same = session.state.phase == RestorePhase::Receiving
                    && session.state.name == state.name
                    && session.state.bytes == state.bytes;
                return if same {
                    no_store(StatusCode::OK, session.view())
                } else {
                    failure(
                        StatusCode::CONFLICT,
                        "Another backup is already being loaded. Finish or cancel it first.",
                    )
                };
            }
            _ => {}
        }
        if layout.journal().exists() {
            return failure(
                StatusCode::CONFLICT,
                "An earlier load did not finish. Restart Oxidal, or remove it first.",
            );
        }
        // Claimed before the files are made, so two tabs cannot both start.
        *open = Some(Session {
            state: state.clone(),
            touched: Instant::now(),
            writing: true,
            watch: Arc::default(),
            journal: None,
        });
    }
    let bytes = request.bytes;
    let made = tokio::task::spawn_blocking(move || -> Result<(), String> {
        let text = |e: std::io::Error| format!("The backup cannot be stored: {e}");
        join::clear(&layout).map_err(text)?;
        for folder in layout.work_folders() {
            media::create_private_dir(&folder).map_err(text)?;
        }
        let path = layout.received();
        check::space_for(path.parent().expect("a private folder"), bytes)?;
        fs::File::create_new(path).map_err(text)?;
        Ok(())
    })
    .await
    .unwrap_or_else(|_| Err("The backup cannot be stored".into()));
    if let Err(reason) = made {
        *shared.loads.open() = None;
        return failure(StatusCode::INSUFFICIENT_STORAGE, &reason);
    }
    shared.loads.change(&id, |session| session.writing = false);
    remove_when_idle(&shared, id);
    no_store(StatusCode::CREATED, state)
}

fn remove_when_idle(shared: &Arc<Shared>, id: String) {
    let shared = Arc::downgrade(shared);
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(IDLE / 12).await;
            let Some(shared) = shared.upgrade() else {
                return;
            };
            let idle = {
                let open = shared.loads.open();
                match open.as_ref().filter(|session| session.state.id == id) {
                    Some(session) => !session.busy() && session.touched.elapsed() > IDLE,
                    None => return,
                }
            };
            if idle {
                let _ = discard(&shared).await;
                return;
            }
        }
    });
}

pub(crate) async fn append(
    State(shared): State<Arc<Shared>>,
    Path(id): Path<String>,
    Query(query): Query<PieceQuery>,
    body: Result<Bytes, BytesRejection>,
) -> Response {
    let piece = match body {
        Ok(piece) => piece,
        Err(e) => return failure(e.status(), "Send at most 8 MiB in one piece"),
    };
    let layout = match layout(&shared) {
        Ok(layout) => layout,
        Err(reason) => return failure(StatusCode::SERVICE_UNAVAILABLE, reason),
    };
    let claimed = shared.loads.change(&id, |session| {
        let state = &session.state;
        if state.phase != RestorePhase::Receiving
            || session.writing
            || state.received != query.offset
            || query.offset + piece.len() as u64 > state.bytes
            || piece.is_empty()
        {
            return Err(Box::new(session.view()));
        }
        session.writing = true;
        Ok(())
    });
    match claimed {
        None => return failure(StatusCode::NOT_FOUND, GONE),
        // The reply says where to continue, for example after a lost reply.
        Some(Err(state)) => return no_store(StatusCode::CONFLICT, *state),
        Some(Ok(())) => {}
    }
    // Finish the piece even when the browser goes away.
    let worker = shared.clone();
    let written = tokio::spawn(async move {
        let length = piece.len() as u64;
        let offset = query.offset;
        let path = layout.received();
        let result = tokio::task::spawn_blocking(move || -> Result<(), String> {
            check::space_for(path.parent().expect("a private folder"), length)?;
            let write = || -> std::io::Result<()> {
                let mut file = fs::OpenOptions::new().write(true).open(&path)?;
                file.seek(SeekFrom::Start(offset))?;
                file.write_all(&piece)
            };
            write().map_err(|e| format!("The backup cannot be stored: {e}"))
        })
        .await
        .unwrap_or_else(|_| Err("The backup cannot be stored".into()));
        let complete = worker.loads.change(&id, |session| {
            session.writing = false;
            if result.is_ok() {
                session.state.received = offset + length;
            }
            let complete = session.state.received == session.state.bytes;
            if complete {
                session.state.phase = RestorePhase::Checking;
            }
            complete
        });
        if complete == Some(true) {
            tokio::spawn(run_check(worker.clone(), id.clone()));
        }
        result.map(|()| worker.loads.view(&id))
    })
    .await;
    match written {
        Ok(Ok(Some(state))) => no_store(StatusCode::OK, state),
        Ok(Ok(None)) => failure(StatusCode::NOT_FOUND, GONE),
        Ok(Err(reason)) => failure(StatusCode::INSUFFICIENT_STORAGE, &reason),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "The backup cannot be stored",
        ),
    }
}

fn unit(shared: &Shared) -> Unit<'_> {
    Unit {
        boosts: &shared.boosts,
        blends: &shared.blends,
        morphs: &shared.rig_playback.morphs,
        calibration: &shared.calibration,
        guitars: &shared.guitars,
        venues: &shared.venues,
        midi: &shared.midi_map,
        media: shared.media.as_ref().ok().map(|store| store.as_ref()),
    }
}

async fn run_check(shared: Arc<Shared>, id: String) {
    let Some(watch) = shared.loads.change(&id, |session| session.watch.clone()) else {
        return;
    };
    let worker = shared.clone();
    let checked = tokio::task::spawn_blocking(move || {
        // Reading every file takes a while, so the playing sound goes first.
        crate::background::run(|| {
            let layout = layout(&worker)?;
            let checked = check::check(&layout, &unit(&worker), &watch);
            if checked.is_err() {
                let _ = join::clear(&layout);
            }
            checked
        })
    })
    .await
    .unwrap_or_else(|_| Err("The check stopped. Nothing changed.".into()));
    shared.loads.change(&id, |session| match checked {
        Ok(checked) => {
            session.state.phase = RestorePhase::Ready;
            session.state.review = Some(checked.review);
            session.journal = Some(checked.journal);
        }
        Err(reason) => {
            session.state.phase = RestorePhase::Refused;
            session.state.reason = Some(reason);
        }
    });
}

pub(crate) async fn apply(State(shared): State<Arc<Shared>>, Path(id): Path<String>) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let claimed = shared.loads.change(&id, |session| {
        if session.state.phase != RestorePhase::Ready {
            return None;
        }
        session.state.phase = RestorePhase::Restoring;
        session.journal.take()
    });
    let journal = match claimed {
        None => return failure(StatusCode::NOT_FOUND, GONE),
        Some(None) => {
            return failure(StatusCode::CONFLICT, "This backup is not ready to load");
        }
        Some(Some(journal)) => journal,
    };
    // The browser may leave; the load goes on and any tab can read the result.
    tokio::spawn(run_apply(shared.clone(), id.clone(), journal));
    match shared.loads.view(&id) {
        Some(state) => no_store(StatusCode::ACCEPTED, state),
        None => failure(StatusCode::NOT_FOUND, GONE),
    }
}

async fn run_apply(shared: Arc<Shared>, id: String, journal: Journal) {
    // Wait for a preset that is being saved, then hold the library still.
    let bundles = shared.bundle_work.clone().acquire_owned().await;
    let access = shared.library_access.clone().write_owned().await;
    let worker = shared.clone();
    let result = tokio::task::spawn_blocking(move || {
        let _held = (bundles, access);
        let _sheets = worker.sheet_write.lock().unwrap_or_else(|e| e.into_inner());
        let layout = layout(&worker)?;
        join::commit(&layout, &journal).map_err(|_| {
            let _ = join::clear(&layout);
            "The card could not be written. Nothing changed.".to_owned()
        })?;
        join::finish(&layout, &unit(&worker), &journal)
            .map_err(|reason| format!("Restart Oxidal to finish loading this backup. {reason}"))
    })
    .await
    .unwrap_or_else(|_| Err("Restart Oxidal to finish loading this backup.".into()));
    shared.song_timelines.reload();
    let mapped = result.as_ref().is_ok_and(|joined| {
        let mut joined = joined.iter();
        joined.any(|j| j.settings == RestoreSettings::KnobMappings && j.add > 0)
    });
    // On its own, so that nothing here can keep the load from ending.
    let after = shared.clone();
    let told = tokio::spawn(async move {
        if mapped {
            read_mappings(&after).await;
        }
        crate::player::library_changed(&after).await;
    });
    let _ = told.await;
    shared.loads.change(&id, |session| match result {
        Ok(_) => session.state.phase = RestorePhase::Done,
        Err(reason) => {
            session.state.phase = RestorePhase::Refused;
            session.state.reason = Some(reason);
        }
    });
}

/// Uses the knob mappings that came with the backup. They only come over when
/// this unit had saved none.
async fn read_mappings(shared: &Shared) {
    let mut control = shared.control.lock().await;
    let state = control.snapshot();
    let saved = std::fs::read(&shared.config.mapping_path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<MappingFile>(&bytes).ok());
    let Some(file) = saved else {
        return;
    };
    let command = Command {
        session: state.session,
        protocol: 1,
        request_id: "restore-mappings".into(),
        expected_revision: Some(state.revision),
        action: Action::Mappings { file },
    };
    if let Ok(state) = control.apply(command, true) {
        shared.events.send_replace(state);
    }
}

/// Closes the open load and removes its files. A load that is over has none
/// left, except one that waits for a restart to finish: closing its message
/// keeps those, and asking again afterwards removes them.
async fn discard(shared: &Arc<Shared>) -> Result<(), String> {
    if let Some(session) = shared.loads.open().as_ref() {
        session.watch.stop.store(true, Ordering::Relaxed);
    }
    let mut waited = 0;
    let over = loop {
        {
            let mut open = shared.loads.open();
            match open.as_ref() {
                Some(session) if session.state.phase == RestorePhase::Restoring => {
                    return Err("This backup is already being loaded".into());
                }
                Some(session) if session.busy() => {}
                session => {
                    let over = session.is_some_and(Session::over);
                    *open = None;
                    break over;
                }
            }
        }
        waited += 1;
        if waited > 200 {
            return Err("The check has not stopped yet. Try again".into());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    };
    if over {
        return Ok(());
    }
    let layout = layout(shared)?;
    tokio::task::spawn_blocking(move || join::clear(&layout))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

pub(crate) async fn cancel(State(shared): State<Arc<Shared>>) -> Response {
    match discard(&shared).await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(reason) => failure(StatusCode::CONFLICT, &reason),
    }
}
