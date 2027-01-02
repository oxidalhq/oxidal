// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

mod artwork;
mod assistants;
mod audio;
mod audio_boot;
mod audio_change;
mod audit;
mod audition;
mod background;
mod background_save;
mod backup;
mod bank_loading;
mod blends;
mod block_settings;
mod boosts;
mod calibration;
pub mod canvas_notes;
mod capture;
mod capture_rig;
mod debug;
mod device;
mod device_capabilities;
mod device_wait;
mod graph_playback;
mod guitars;
mod keep_ready;
mod levels;
mod library_removal;
mod listen;
mod local_models;
pub mod media;
mod media_api;
mod media_import;
mod media_wav;
mod media_zip;
mod metronome;
mod midi_map;
mod midi_recall;
mod monitor;
mod monitor_history;
mod morph;
mod native_defaults;
mod native_editor;
mod native_engine;
mod native_handoff;
mod packs;
mod playback;
mod playback_recovery;
mod player;
mod plugins;
mod presets;
pub mod protect;
mod provider;
mod rehearsal;
mod rig_library;
mod rig_playback;
mod rig_recovery;
mod scene_draft;
mod set_order;
mod setup;
mod sheets;
mod song_api;
mod song_links;
mod song_timeline;
mod songs;
mod split_jobs;
mod split_models;
mod split_pace;
mod stem_import;
mod storage_lock;
mod switch_layout;
mod tempo;
mod terminal;
mod timing;
mod tuner;
mod venues;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request, State, rejection::JsonRejection},
    http::StatusCode,
    middleware::{self, Next},
    response::{
        IntoResponse, Response, Sse,
        sse::{Event, KeepAlive},
    },
    routing::{get, post},
};
use oxidal_control::{Action, Command, Control, MappingFile, Snapshot};
use oxidal_graph::{Rig, Validation};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{convert::Infallible, net::SocketAddr, path::PathBuf, sync::Arc, time::Duration};
use tokio::sync::{Mutex, watch};
use tower_http::services::{ServeDir, ServeFile};

/// Development appliance capabilities; audio is deliberately unavailable.
/// @see docs/architecture.md
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Capabilities {
    pub protocol: u8,
    pub version: String,
    pub audio_available: bool,
    pub midi_transport: String,
    pub native_editor: bool,
    #[serde(default)]
    pub build: Build,
}

/// The source this daemon was built from. The commit is missing when it was
/// built without the packaging tools. See os/README.md.
#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Build {
    pub commit: Option<String>,
    /// Uncommitted changes were included.
    pub modified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ApiError {
    pub error: String,
    /// What kind of failure this is, so a client can choose one recovery
    /// action without parsing the sentence (Sprint 07 7.24).
    pub code: ErrorCode,
}

/// Stable failure kinds shared by every endpoint.
/// @see docs/architecture.md
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// The request itself is wrong; changing it is the only fix.
    Invalid,
    /// The target no longer exists; refresh to see what does.
    NotFound,
    /// Something changed since the client read it; check again, then retry.
    Conflict,
    /// Another operation is still running; retry when it finishes.
    Busy,
    /// Protect is on; turn it off to change this.
    Locked,
    /// A service or device is not available now; retry later.
    Unavailable,
    /// The device took too long.
    Timeout,
    /// Device storage is full or unwritable.
    Storage,
    /// Anything else; the sentence and Details explain.
    Internal,
}

impl ErrorCode {
    /// One mapping for every handler: the status decides, with the few
    /// statuses that carry two meanings split by their wording.
    pub fn of(status: StatusCode, error: &str) -> Self {
        let lower = error.to_ascii_lowercase();
        match status.as_u16() {
            400 | 413 | 415 | 422 => Self::Invalid,
            404 | 410 => Self::NotFound,
            409 if lower.contains("in progress") || lower.contains("already") => Self::Busy,
            409 | 412 => Self::Conflict,
            423 => Self::Locked,
            429 => Self::Busy,
            408 | 504 => Self::Timeout,
            507 => Self::Storage,
            502 | 503 => Self::Unavailable,
            _ if lower.contains("no space") || lower.contains("read-only") => Self::Storage,
            _ => Self::Internal,
        }
    }
}

/// Schema generation root. Rust wire types are the contract source of truth.
/// @see docs/architecture.md
#[derive(Debug, Serialize, Deserialize, JsonSchema)]
pub struct Contract {
    pub media_library: media_api::MediaLibrary,
    pub media_upload_request: media_api::UploadRequest,
    pub media_upload_state: media_api::UploadState,
    pub media_asset_update: media_api::AssetUpdate,
    pub song_view: songs::SongView,
    pub song_list: songs::SongList,
    pub song_current_split: split_jobs::CurrentSplit,
    pub song_import_stems: stem_import::ImportStems,
    pub song_save_mix: songs::SaveMix,
    pub song_mix_revision: songs::MixRevision,
    pub song_split_job: split_jobs::SplitJob,
    pub song_start_split: split_jobs::StartSplit,
    pub song_split_options: split_jobs::Options,
    pub splitter_setup: split_models::SplitterSetup,
    pub splitter_install: split_models::InstallSplitterModel,
    pub sheet_page: sheets::SheetPage,
    pub sheet_document: sheets::SheetDocument,
    pub sheet_write: sheets::SheetWrite,
    pub sheet_mutation: sheets::SheetMutation,
    pub sheet_delete: sheets::SheetDelete,
    pub sheet_references: sheets::SheetReferences,
    pub sheet_links: sheets::SheetLinks,
    pub sheet_link_update: sheets::SheetLinkUpdate,
    pub sheet_archive: sheets::SheetArchive,
    pub sheet_restore: sheets::SheetRestore,
    pub sheet_restored: sheets::SheetRestored,
    pub sheet_failure: sheets::SheetFailure,
    pub song_links: song_links::Links,
    pub song_link_update: song_links::Update,
    pub scene_notes: canvas_notes::scenes::SceneNotes,
    pub scene_notes_update: canvas_notes::scenes::SceneNotesUpdate,
    pub canvas_notes: canvas_notes::CanvasNotes,
    pub canvas_notes_update: canvas_notes::CanvasNotesUpdate,
    pub practice_timing: timing::Timing,
    pub song_peaks: timing::Peaks,
    pub switch_layout_state: oxidal_presets::switches::SwitchLayoutState,
    pub switch_layout_update: oxidal_presets::switches::SwitchLayoutUpdate,
    pub release_switches: switch_layout::ReleaseSwitches,
    pub switch_press: switch_layout::SwitchPress,
    pub tempo_state: tempo::TempoState,
    pub tempo_command: tempo::TempoCommand,
    pub metronome_state: metronome::MetronomeState,
    pub metronome_request: metronome::MetronomeRequest,
    pub player_snapshot: player::PlayerSnapshot,
    pub song_timeline: song_timeline::TimelineView,
    pub save_song_timeline: song_timeline::SaveTimeline,
    pub player_request: player::PlayerRequest,
    pub player_order: player::PlayerOrder,
    pub venue_state: venues::VenueState,
    pub venue_request: venues::VenueRequest,
    pub capture_state: capture::CaptureState,
    pub reamp_request: capture::ReampRequest,
    pub capture_stop: capture::StopRequest,
    pub removal_preview: oxidal_presets::RemovalPreview,
    pub protect_state: protect::ProtectState,
    pub keep_ready: oxidal_presets::KeepReady,
    pub bank_recall: keep_ready::BankRecall,
    pub performance_screen: calibration::performance::Screen,
    pub paths_request: calibration::PathsRequest,
    pub path_readings: Vec<oxidal_engine::measurement::paths::PathReading>,
    pub performance_result: calibration::performance::ResultRows,
    pub startup_state: audio_boot::StartupState,
    pub startup_update: audio_boot::StartupUpdate,
    pub model_removal_preview: oxidal_presets::ModelRemovalPreview,
    pub model_removal_request: oxidal_presets::ModelRemovalRequest,
    pub model_removal_result: oxidal_presets::ModelRemovalResult,
    pub folder_removal_preview: oxidal_presets::FolderRemovalPreview,
    pub folder_removal_request: oxidal_presets::FolderRemovalRequest,
    pub folder_removal_result: oxidal_presets::FolderRemovalResult,
    pub removal_request: oxidal_presets::RemovalRequest,
    pub removal_result: oxidal_presets::RemovalResult,
    pub local_model: local_models::LocalModel,
    pub capture_levels: oxidal_presets::CaptureLevels,
    pub local_model_page: local_models::LocalModelPage,
    pub model_folder_list: local_models::ModelFolderList,
    pub model_folder_edit: oxidal_presets::FolderEdit,
    pub native_defaults: oxidal_tone3000::preferences::Snapshot,
    pub native_defaults_update: oxidal_tone3000::preferences::Update,
    pub capture_engine: oxidal_tone3000::protocol::CaptureEngine,
    pub rig_document: rig_library::RigDocument,
    pub rig_library: rig_library::RigPage,
    pub block_settings: block_settings::BlockSettingsLibrary,
    pub block_settings_command: block_settings::BlockSettingsCommand,
    pub rig_publish: rig_library::RigPublish,
    pub capture_rig_request: capture_rig::CaptureRigRequest,
    pub rig_sleep_plan: oxidal_presets::manifest::RigSleepPlan,
    pub rig_native_sources: Vec<rig_library::RigNativeSource>,
    pub lv2_catalog: oxidal_lv2::PluginCatalog,
    pub graph_presets: Vec<oxidal_presets::SavedGraph>,
    pub stage_model: provider::download::StageModel,
    pub staged_model: provider::download::StagedModel,
    pub model_download_progress: provider::download::ModelDownloadProgress,
    pub tone_page: provider::catalog::Page<provider::catalog::Tone>,
    pub model_page: provider::catalog::Page<provider::catalog::Model>,
    pub tone_query: provider::catalog::ToneQuery,
    pub model_query: provider::catalog::ModelQuery,
    pub account_state: provider::AccountState,
    pub account_command: provider::AccountCommand,
    pub snapshot: Snapshot,
    pub command: Command,
    pub rig: Rig,
    pub validation: Validation,
    pub capabilities: Capabilities,
    pub terminal_state: oxidal_debug::terminal::State,
    pub terminal_command: oxidal_debug::terminal::Command,
    pub debug_state: oxidal_debug::State,
    pub debug_command: oxidal_debug::Command,
    pub monitoring: monitor::Monitoring,
    pub monitoring_history: monitor_history::History,
    pub control_audit: audit::AuditHistory,
    pub network_state: oxidal_device::NetworkState,
    pub device_certificate: oxidal_device::PublicCertificate,
    pub network_command: oxidal_device::Command,
    pub effect_packs: oxidal_device::packs::PackState,
    pub storage_state: oxidal_device::storage::StorageState,
    pub storage_request: storage_lock::StorageRequest,
    pub password_request: device::PasswordRequest,
    pub password_reply: device::PasswordReply,
    pub audio_state: oxidal_audio::lifecycle::AudioState,
    pub rig_audio_state: oxidal_engine::protocol::RigAudioState,
    pub rig_audio_command: oxidal_engine::protocol::RigAudioCommand,
    pub bank_loading: bank_loading::BankLoading,
    pub graph_audio_state: oxidal_lv2::protocol::GraphAudioState,
    pub graph_audio_command: oxidal_lv2::protocol::GraphAudioCommand,
    pub audio_command: oxidal_audio::lifecycle::AudioCommand,
    pub audio_change_state: audio_change::AudioChangeState,
    pub audio_change_request: audio_change::AudioChangeRequest,
    pub audio_devices: oxidal_audio::AudioDevices,
    pub transpose: oxidal_audio::tools::Transpose,
    pub unit_levels: oxidal_audio::tools::HostLevels,
    pub guitars: guitars::Guitars,
    pub assistants: assistants::AssistantsState,
    pub assistants_command: assistants::AssistantsCommand,
    pub tuner_state: tuner::TunerState,
    pub tuner_update: tuner::TunerUpdate,
    pub boosts: boosts::BoostState,
    pub boost_update: boosts::BoostUpdate,
    pub calibration: calibration::CalibrationState,
    pub calibration_coverage: calibration::CalibrationCoverage,
    pub morph_profiles: Vec<oxidal_engine::protocol::MorphProfile>,
    pub morph_update: morph::MorphUpdate,
    pub backup_sizes: backup::BackupSizes,
    pub restore_request: backup::RestoreRequest,
    pub restore_status: backup::RestoreStatus,
    pub scene_blends: blends::Blends,
    pub scene_blend_update: blends::BlendUpdate,
    pub scene_draft: scene_draft::SceneDraftState,
    pub scene_draft_update: scene_draft::SceneDraftUpdate,
    pub voice_request: provider::voice::VoiceRequest,
    pub voice_ready: provider::voice::VoiceReady,
    pub voice_list: provider::voice::VoiceList,
    pub named_captures: provider::named::NamedCaptures,
    pub complete_captures: provider::named::CompleteCaptures,
    pub captures_completed: provider::named::CapturesCompleted,
    pub calibration_command: calibration::CalibrationCommand,
    pub midi_devices: oxidal_audio::midi::Devices,
    pub midi_map: oxidal_presets::MidiMap,
    pub midi_map_update: oxidal_presets::MidiMapUpdate,
    pub midi_template_apply: midi_map::MidiTemplateApply,
    pub midi_test: midi_map::MidiTest,
    pub midi_learn: midi_map::MidiLearn,
    pub midi_action: midi_recall::MidiAction,
    pub midi_navigate: midi_map::MidiNavigate,
    pub midi_position: midi_recall::MidiPosition,
    pub audio_probe: oxidal_audio::AudioProbe,
    pub test_sound: oxidal_audio::test_sound::TestSound,
    pub test_sound_result: oxidal_audio::test_sound::TestSoundResult,
    pub setup_progress: setup::SetupProgress,
    pub audio_probe_result: oxidal_audio::AudioProbeResult,
    pub error: ApiError,
    pub preset_details: oxidal_presets::DetailsCatalog,
    pub preset_details_update: oxidal_presets::DetailsUpdate,
    pub library_catalog: oxidal_presets::LibraryCatalog,
    pub set_order: oxidal_presets::SetOrder,
    pub rehearsal: rehearsal::Report,
    pub occurrence_edit: oxidal_presets::OccurrenceEdit,
    pub preset_versions: oxidal_presets::VersionView,
    pub preset_version_edit: oxidal_presets::VersionEdit,
    pub library_update: oxidal_presets::LibraryUpdate,
    pub library: oxidal_presets::Library,
    pub preset: oxidal_presets::Inspection,
    pub artwork: Vec<artwork::AssetArtwork>,
    pub preset_blocks: Vec<oxidal_presets::PresetBlock>,
    pub native_editor: oxidal_tone3000::protocol::EditorSnapshot,
    pub native_command: oxidal_tone3000::protocol::EditorCommand,
}

/// Local-only service settings. LAN access requires separate pairing/security design.
/// @see docs/architecture.md
#[derive(Debug, Clone)]
pub struct Config {
    pub debug_socket: Option<PathBuf>,
    pub device_socket: Option<PathBuf>,
    pub simulator: bool,
    pub native_worker: Option<PathBuf>,
    pub audio_worker: Option<PathBuf>,
    pub graph_worker: Option<PathBuf>,
    pub rig_worker: Option<PathBuf>,
    pub mapping_path: PathBuf,
    pub preset_dir: PathBuf,
    /// Session media store root; `None` leaves media unavailable (tests).
    pub media_dir: Option<PathBuf>,
    pub ui_dir: PathBuf,
    pub shutdown: Option<watch::Receiver<bool>>,
}

#[derive(Debug)]
struct Shared {
    audition: audition::Audition,
    boot: Arc<audio_boot::Policy>,
    audio_change: Arc<audio_change::Change>,
    account: provider::Account,
    artwork_work: Arc<tokio::sync::Semaphore>,
    bundle_work: Arc<tokio::sync::Semaphore>,
    /// One library download at a time.
    backup_work: Arc<tokio::sync::Semaphore>,
    loads: backup::Loads,
    catalog_work: Arc<tokio::sync::Semaphore>,
    library_access: Arc<tokio::sync::RwLock<()>>,
    debug: debug::DebugBridge,
    network_details: oxidal_device::public_network::Readback,
    device_capabilities: device_capabilities::DeviceCapabilities,
    monitor: watch::Receiver<monitor::Monitoring>,
    history: Arc<monitor_history::Journal>,
    audit: audit::Audit,
    playback: playback::Playback,
    graph_playback: graph_playback::GraphPlayback,
    levels: Arc<levels::Levels>,
    midi_map: Arc<oxidal_presets::MidiMapStore>,
    midi_action: watch::Sender<midi_recall::MidiAction>,
    set_position: std::sync::Mutex<Option<midi_recall::PlayingOccurrence>>,
    set_recall: tokio::sync::Mutex<()>,
    guitars: Arc<guitars::Store>,
    assistants: Arc<assistants::Store>,
    tuner: tuner::Standalone,
    setup: setup::Store,
    boosts: Arc<boosts::Store>,
    blends: Arc<blends::Store>,
    scene_draft: scene_draft::Store,
    calibration: Arc<calibration::Store>,
    rig_playback: rig_playback::RigPlayback,
    control: Mutex<Control>,
    native: Arc<Mutex<Option<native_editor::Worker>>>,
    presets: Arc<std::sync::Mutex<oxidal_presets::Store>>,
    events: watch::Sender<Snapshot>,
    protect: Arc<protect::Protect>,
    media: Result<Arc<media::Store>, String>,
    uploads: media_api::Uploads,
    song_write: Arc<tokio::sync::Semaphore>,
    sheet_write: std::sync::Mutex<()>,
    split_jobs: split_jobs::Jobs,
    player: player::Player,
    song_timelines: song_timeline::Timelines,
    switch_gates: tokio::sync::Mutex<switch_layout::Gates>,
    tempo: tempo::Tempo,
    metronome: metronome::Metronome,
    venues: venues::Venues,
    captures: capture::Captures,
    config: Config,
}

/// Builds the same router used by the native binary and network integration tests.
/// @see docs/architecture.md
pub fn router(config: Config) -> Result<Router, String> {
    router_with_shutdown(config).map(|(router, _)| router)
}

/// Completion handles outlive HTTP serving so daemon shutdown reaps audio workers first.
#[derive(Debug)]
pub struct WorkersStopped {
    audio: watch::Receiver<bool>,
    graph: watch::Receiver<bool>,
    rig: watch::Receiver<bool>,
}
impl WorkersStopped {
    pub async fn wait(mut self) -> Result<(), String> {
        for done in [&mut self.audio, &mut self.graph, &mut self.rig] {
            done.wait_for(|v| *v)
                .await
                .map_err(|_| "Playback owner exited without cleanup acknowledgement")?;
        }
        Ok(())
    }
}
pub fn router_with_shutdown(config: Config) -> Result<(Router, WorkersStopped), String> {
    oxidal_presets::RemovalStore::new(config.preset_dir.clone())
        .recover()
        .map_err(|e| format!("Cannot recover interrupted preset removal: {e}"))?;
    // A load that a power cut interrupted finishes here, before any store reads
    // its files. Trouble with it never keeps Oxidal from starting.
    if let Err(reason) = backup::recover(&config) {
        eprintln!("Cannot finish loading a library backup: {reason}");
    }
    let mut control = Control::default();
    match std::fs::read(&config.mapping_path) {
        Ok(bytes) => {
            if bytes.len() > 65536 {
                return Err("Mapping file exceeds 64 KiB".into());
            }
            let file: MappingFile =
                serde_json::from_slice(&bytes).map_err(|e| format!("Invalid mapping file: {e}"))?;
            control.apply(
                Command {
                    session: control.snapshot().session,
                    protocol: 1,
                    request_id: "restore-mappings".into(),
                    expected_revision: Some(0),
                    action: Action::Mappings { file },
                },
                true,
            )?;
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
        Err(e) => return Err(format!("Cannot read mapping file: {e}")),
    }
    let (events, _) = watch::channel(control.snapshot());
    let ui = Router::new()
        .fallback_service(
            ServeDir::new(&config.ui_dir)
                .not_found_service(ServeFile::new(config.ui_dir.join("index.html"))),
        )
        .layer(middleware::from_fn(ui_cache));
    let (monitor_updates, monitor) = watch::channel(monitor::Monitoring::default());
    let library_access = Arc::new(tokio::sync::RwLock::new(()));
    let audio_change = Arc::new(audio_change::Change::new(&config.preset_dir)?);
    let boot = Arc::new(audio_boot::Policy::new(
        config.preset_dir.join("boot-audio.json"),
    ));
    let levels = Arc::new(levels::Levels::load(
        config.preset_dir.join("unit-levels.json"),
    ));
    // The saved venue EQ is known before any audio owner starts a stream.
    let venues = venues::Venues::load(config.preset_dir.join("venues.json"));
    levels.set_venue(Some(venues.applied_now()));
    let midi_map = Arc::new(oxidal_presets::MidiMapStore::new(config.preset_dir.clone()));
    let midi_action = watch::channel(midi_recall::MidiAction::default()).0;
    let (midi_events, midi_event_rx) = tokio::sync::mpsc::channel(32);
    let protect = Arc::new(protect::Protect::new(
        config.preset_dir.join("protect.json"),
    ));
    let audio_context = || audio_change::OwnerContext {
        library_access: library_access.clone(),
        change: audio_change.clone(),
        protect: protect.clone(),
    };
    // Media trouble never stops the daemon: its routes report it instead.
    let media = match &config.media_dir {
        None => Err("no media directory is configured".to_owned()),
        Some(dir) => media::Store::open(dir).map(Arc::new).map_err(|e| {
            let reason = match e {
                media::MediaError::Invalid(reason) | media::MediaError::Io(reason) => reason,
                other => format!("{other:?}"),
            };
            eprintln!("Media store {} unavailable: {reason}", dir.display());
            reason
        }),
    };
    let player = player::Player::load(
        config.preset_dir.join("player.json"),
        media.as_ref().ok().map(|store| store.as_ref()),
    );
    let shared = Arc::new(Shared {
        audition: audition::Audition::default(),
        media,
        uploads: media_api::Uploads::default(),
        song_write: Arc::new(tokio::sync::Semaphore::new(1)),
        sheet_write: std::sync::Mutex::new(()),
        split_jobs: split_jobs::Jobs::load(
            config
                .media_dir
                .as_deref()
                .unwrap_or(&config.preset_dir)
                .with_file_name("splitter-models"),
        ),
        player,
        song_timelines: song_timeline::Timelines::default(),
        switch_gates: Default::default(),
        tempo: tempo::Tempo::load(config.preset_dir.join("tempo.json")),
        metronome: metronome::Metronome::load(config.preset_dir.join("metronome.json")),
        venues,
        captures: capture::Captures::new(protect.job_flag()),
        protect: protect.clone(),
        boot: boot.clone(),
        account: provider::Account::new(
            config.preset_dir.join("accounts"),
            config.shutdown.clone(),
        )?,
        artwork_work: Arc::new(tokio::sync::Semaphore::new(1)),
        bundle_work: Arc::new(tokio::sync::Semaphore::new(1)),
        backup_work: Arc::new(tokio::sync::Semaphore::new(1)),
        loads: backup::Loads::default(),
        catalog_work: Arc::new(tokio::sync::Semaphore::new(1)),
        debug: debug::DebugBridge::new(config.debug_socket.clone()),
        network_details: oxidal_device::public_network::Readback::default(),
        device_capabilities: device_capabilities::DeviceCapabilities::default(),
        history: Arc::new(monitor_history::Journal::new(
            config.preset_dir.join("monitor-history"),
        )),
        audit: audit::Audit::new(config.preset_dir.join("control-audit")),
        monitor,
        playback: playback::Playback::new(
            &config,
            boot.clone(),
            protect.clone(),
            levels.clone(),
            audio_context(),
            midi_map.clone(),
            midi_events.clone(),
        )?,
        graph_playback: graph_playback::GraphPlayback::new(
            &config,
            boot.clone(),
            levels.clone(),
            audio_context(),
            midi_map.clone(),
            midi_events.clone(),
        )?,
        rig_playback: rig_playback::RigPlayback::new(
            &config,
            boot,
            protect.clone(),
            levels.clone(),
            audio_context(),
            midi_map.clone(),
            rig_playback::MidiOutputs {
                events: midi_events,
                action: midi_action.clone(),
            },
        )?,
        audio_change,
        levels,
        midi_map,
        midi_action,
        set_position: Default::default(),
        set_recall: Default::default(),
        library_access,
        guitars: Arc::new(guitars::Store::load(config.preset_dir.join("guitars.json"))),
        assistants: Arc::new(assistants::Store::load(
            config.preset_dir.join("assistants.json"),
        )),
        tuner: tuner::Standalone::default(),
        setup: setup::Store::load(config.preset_dir.join("setup.json")),
        boosts: Arc::new(boosts::Store::load(config.preset_dir.join("boosts.json"))),
        blends: Arc::new(blends::Store::load(config.preset_dir.join("blends.json"))),
        scene_draft: scene_draft::Store::default(),
        calibration: Arc::new(calibration::Store::load(
            config.preset_dir.join("calibration.json"),
        )),
        control: Mutex::new(control),
        native: Arc::new(Mutex::new(native_editor::Worker::start(&config)?)),
        presets: Arc::new(std::sync::Mutex::new(oxidal_presets::Store::new(
            config.preset_dir.clone(),
        ))),
        events,
        config,
    });
    monitor::start(Arc::downgrade(&shared), monitor_updates);
    monitor_history::start(Arc::downgrade(&shared));
    calibration::survey::start(&shared);
    boosts::watch_playback(Arc::downgrade(&shared));
    midi_recall::start(Arc::downgrade(&shared), midi_event_rx);
    player::follow(Arc::downgrade(&shared));
    song_timeline::follow(Arc::downgrade(&shared));
    tempo::follow(Arc::downgrade(&shared));
    metronome::follow(Arc::downgrade(&shared));
    venues::expire(Arc::downgrade(&shared));
    capture::follow(Arc::downgrade(&shared));
    song_links::follow_saves(Arc::downgrade(&shared));
    let stopped = WorkersStopped {
        audio: shared.playback.finished.clone(),
        graph: shared.graph_playback.finished.clone(),
        rig: shared.rig_playback.finished.clone(),
    };
    let weak = Arc::downgrade(&shared);
    tokio::spawn(async move {
        let mut timer = tokio::time::interval(std::time::Duration::from_millis(250));
        loop {
            timer.tick().await;
            let Some(shared) = weak.upgrade() else {
                break;
            };
            let mut control = shared.control.lock().await;
            if let Some(state) = control.expire_edit(std::time::Instant::now()) {
                shared.events.send_replace(state);
            }
        }
    });
    let api = Router::new()
        .route("/health", get(health))
        .route(
            "/account/tone3000",
            get(provider::state).post(provider::command),
        )
        .route(
            "/models/local",
            get(local_models::list)
                .post(local_models::upload)
                .layer(DefaultBodyLimit::max(oxidal_presets::MAX_FILE_BYTES)),
        )
        .route(
            "/models/local/{id}/levels",
            get(local_models::capture_levels),
        )
        .route("/models/local/{id}/download", get(local_models::download))
        .route("/models/local/collection", post(local_models::collection))
        .route(
            "/models/local/folders",
            get(local_models::folders)
                .post(local_models::edit_folders)
                .layer(DefaultBodyLimit::max(512 * 1024)),
        )
        .route(
            "/models/local/removal",
            get(library_removal::preview_model).post(library_removal::remove_model),
        )
        .route(
            "/models/local/removal/folder",
            get(library_removal::preview_folder).post(library_removal::remove_folder),
        )
        .route("/tone3000/stage", post(provider::download::stage))
        .route(
            "/tone3000/download-progress",
            get(provider::download::progress),
        )
        .route(
            "/tone3000/voice",
            get(provider::voice::list).post(provider::voice::create),
        )
        .route(
            "/presets/named-captures/{kind}/{id}",
            get(provider::named::named).post(provider::named::complete),
        )
        .route("/tone3000/profile", get(provider::catalog::profile))
        .route(
            "/tone3000/profile/image",
            get(provider::images::profile_image),
        )
        .route(
            "/tone3000/tones/{id}/creator-image",
            get(provider::images::creator_image),
        )
        .route("/tone3000/tones", get(provider::catalog::tones))
        .route("/tone3000/tones/{id}", get(provider::catalog::tone))
        .route(
            "/tone3000/tones/{id}/image",
            get(provider::images::tone_image),
        )
        .route("/tone3000/models", get(provider::catalog::models))
        .route("/monitor", get(monitor::state))
        .route("/audit", get(audit::history))
        .route("/audit/export", get(audit::export))
        .route("/backup/library", get(backup::library))
        .route("/backup/sizes", get(backup::sizes))
        .route("/backup/preset/{revision}", get(backup::preset))
        .route(
            "/restore",
            get(backup::read)
                .post(backup::create)
                .delete(backup::cancel),
        )
        .route(
            "/restore/{id}",
            axum::routing::put(backup::append).layer(DefaultBodyLimit::max(media_api::CHUNK_LIMIT)),
        )
        .route("/restore/{id}/apply", post(backup::apply))
        .route("/monitor/history", get(monitor_history::state))
        .route("/monitor/history/export", get(monitor_history::export))
        .route("/monitor/events", get(monitor::events))
        .route("/debug", get(debug::state).post(debug::command))
        .route("/debug/logs", get(debug::logs))
        .route("/terminal/{mode}", post(terminal::command))
        .route("/device/network", get(device::state).post(device::command))
        .route("/device/password", post(device::password))
        .route(
            "/device/storage",
            get(storage_lock::state).post(storage_lock::change),
        )
        .route("/packs", get(packs::state))
        .route("/packs/{id}/copyright", get(packs::copyright))
        .route("/packs/{id}/{action}", post(packs::change))
        .route("/audio", get(playback::state).post(playback::command))
        .route("/audio/working-rig", post(native_handoff::use_working_rig))
        .route(
            "/audio/change",
            get(audio_change::state)
                .post(audio_change::command)
                .layer(DefaultBodyLimit::max(audio_change::REQUEST_BYTES)),
        )
        .route(
            "/transpose",
            get(levels::transpose).post(levels::set_transpose),
        )
        .route("/levels", get(levels::state).post(levels::update))
        .route("/protect", get(protect::state).post(protect::update))
        .route(
            "/presets/keep-ready",
            get(keep_ready::state).post(keep_ready::update),
        )
        .route("/presets/keep-ready/recall", post(keep_ready::recall))
        .route(
            "/startup",
            get(audio_boot::startup).post(audio_boot::set_startup),
        )
        .route(
            "/assistants",
            get(assistants::state).post(assistants::update),
        )
        .route("/guitars", get(guitars::state).post(guitars::update))
        .route("/tuner", get(tuner::state).post(tuner::update))
        .route("/boosts", get(boosts::state).post(boosts::update))
        .route("/morph", get(morph::state).post(morph::update))
        .route("/scene-blends", get(blends::state).post(blends::update))
        .route(
            "/calibration",
            get(calibration::state).post(calibration::command),
        )
        .route("/calibration/preview", post(calibration::preview))
        .route("/calibration/compare", post(calibration::compare))
        .route("/calibration/paths", post(calibration::paths))
        .route("/listen", post(listen::listen))
        .route("/audition", get(audition::get).post(audition::post))
        .route("/audition/{id}/{label}", get(audition::preview))
        .route(
            "/calibration/performance",
            post(calibration::performance::screen),
        )
        .route("/calibration/coverage", get(calibration::coverage))
        .route(
            "/native/defaults",
            get(native_defaults::state)
                .post(native_defaults::update)
                .layer(DefaultBodyLimit::max(96 * 1024)),
        )
        .route("/native/engine", get(native_engine::state))
        .route(
            "/graph-audio",
            get(graph_playback::state).post(graph_playback::command),
        )
        .route(
            "/rig-audio",
            get(rig_playback::state)
                .post(rig_playback::command)
                .layer(DefaultBodyLimit::max(
                    oxidal_engine::protocol::REQUEST_LIMIT,
                )),
        )
        .route("/rig-audio/bank", get(bank_loading::state))
        .route("/plugins/lv2", get(plugins::catalog))
        .route("/plugins/lv2/artwork", get(plugins::artwork))
        .route(
            "/presets/block-settings",
            get(block_settings::list)
                .post(block_settings::change)
                .layer(DefaultBodyLimit::max(32768)),
        )
        .route("/presets/rig-sources", get(rig_library::native_sources))
        .route("/presets/graphs", get(presets::graphs))
        .route(
            "/presets/rigs",
            get(rig_library::list)
                .post(rig_library::publish)
                .layer(DefaultBodyLimit::max(rig_library::PUBLISH_LIMIT)),
        )
        .route(
            "/presets/rigs/from-captures",
            post(capture_rig::build).layer(DefaultBodyLimit::max(4096)),
        )
        .route("/presets/rigs/{revision}", get(rig_library::read))
        .route("/presets/rigs/{revision}/blocks", get(rig_library::blocks))
        .route(
            "/presets/rigs/{revision}/sleep-plan",
            get(rig_library::sleep_plan),
        )
        .route(
            "/presets/rigs/{revision}/scene-notes",
            get(canvas_notes::scenes::view)
                .put(canvas_notes::scenes::update)
                .layer(DefaultBodyLimit::max(64 * 1024)),
        )
        // Notes are small JSON; the limit covers a full set with headroom.
        .route(
            "/presets/rigs/{revision}/notes",
            get(canvas_notes::view)
                .put(canvas_notes::update)
                .layer(DefaultBodyLimit::max(512 * 1024)),
        )
        .route(
            "/presets/rigs/{revision}/resources/{resource}/import",
            post(rig_library::import_resource),
        )
        .route("/audio/devices", get(audio::devices))
        .route("/midi/devices", get(audio::midi_devices))
        .route("/midi/map", get(midi_map::state).post(midi_map::replace))
        .route(
            "/scene-draft",
            get(scene_draft::state).put(scene_draft::replace),
        )
        .route("/midi/template", post(midi_map::apply_template))
        .route("/midi/test", post(midi_map::test))
        .route("/midi/learn", post(midi_map::learn))
        .route("/midi/action", get(midi_map::action))
        .route("/midi/navigate", post(midi_map::navigate))
        .route("/midi/position", get(midi_map::position))
        .route("/midi/mute", post(midi_map::mute))
        .route("/midi/boost", post(midi_map::boost))
        .route("/audio/probe", post(audio::probe_admitted))
        .route("/audio/test-sound", post(setup::test_sound))
        .route("/setup", get(setup::state).put(setup::update))
        .route(
            "/native",
            get(native_editor::state).post(native_editor::command),
        )
        .route(
            "/native/drafts/{id}",
            axum::routing::delete(native_editor::release_draft),
        )
        .route(
            "/presets",
            get(presets::list)
                .post(presets::import)
                .layer(DefaultBodyLimit::max(oxidal_presets::MAX_FILE_BYTES)),
        )
        .route(
            "/presets/removal",
            get(library_removal::preview).post(library_removal::remove),
        )
        .route(
            "/presets/catalog",
            get(presets::catalog).post(presets::manage),
        )
        .route("/presets/set-list/rehearsal", get(rehearsal::read))
        .route("/presets/set-list/{id}/recall", post(set_order::jump))
        .route(
            "/presets/set-list",
            get(set_order::read).post(set_order::edit),
        )
        .route(
            "/presets/catalog/{kind}/{first}/versions",
            get(presets::versions).post(presets::edit_version),
        )
        .route(
            "/presets/details",
            get(presets::details)
                .post(presets::edit_details)
                .layer(DefaultBodyLimit::max(64 * 1024)),
        )
        .route("/presets/{id}/original", get(presets::original))
        .route("/presets/owned/{id}/download", get(presets::owned_download))
        .route("/models/{id}/artwork", get(artwork::model_list))
        .route(
            "/models/{id}/artwork/{key}",
            get(artwork::model_read).post(artwork::model_download),
        )
        .route("/presets/{id}/layout", get(artwork::layout))
        .route("/presets/{id}/artwork", get(artwork::list))
        .route(
            "/presets/{id}/artwork/{key}",
            get(artwork::read).post(artwork::download),
        )
        .route("/capture", get(capture::state))
        .route("/capture/record-di", post(capture::record_di))
        .route("/capture/reamp", post(capture::reamp))
        .route("/capture/stop", post(capture::stop))
        .route("/media/assets/{id}/wav", get(media_api::download_wav))
        .route("/venues", get(venues::state))
        .route("/venues/commands", post(venues::command))
        .route("/venues/preview/keep", post(venues::keep))
        .route(
            "/presets/switch-layout/{kind}/{id}",
            get(switch_layout::get).post(switch_layout::save),
        )
        .route(
            "/presets/switch-layout/{kind}/{id}/action",
            post(switch_layout::press),
        )
        .route(
            "/presets/switch-layout/{kind}/{id}/release",
            post(switch_layout::release),
        )
        .route("/tempo", get(tempo::state).post(tempo::command))
        .route("/metronome", get(metronome::state).post(metronome::command))
        .route("/player", get(player::state))
        .route("/player/events", get(player::events))
        .route("/player/commands", post(player::command))
        .route("/player/order", axum::routing::put(player::reorder))
        .route("/media", get(media_api::library))
        .merge(sheets::routes())
        .route("/media/songs", get(song_api::list))
        .route("/media/songs/{source}", get(song_api::view))
        .route(
            "/media/songs/{source}/timeline",
            get(song_timeline::view).put(song_timeline::save),
        )
        .route("/media/songs/import-stems", post(song_api::import_stems))
        .route(
            "/media/songs/{source}/splits/{split}",
            axum::routing::delete(song_api::remove_split),
        )
        .route("/media/split-options", get(split_jobs::options))
        .route("/media/split-job", get(split_jobs::current))
        .route("/media/splitter", get(split_models::state))
        .route(
            "/media/splitter/{mode}",
            axum::routing::post(split_models::install).delete(split_models::remove),
        )
        .route(
            "/media/song-links",
            get(song_links::view).post(song_links::update),
        )
        .route(
            "/media/songs/{source}/split-job",
            get(split_jobs::status)
                .post(split_jobs::start)
                .delete(split_jobs::cancel),
        )
        .route(
            "/media/songs/{source}/mixes",
            post(song_api::save_mix).delete(song_api::remove_mix),
        )
        .route(
            "/media/songs/{source}/splits/{split}/stems/{role}/wav",
            get(song_api::download_stem),
        )
        .route(
            "/media/songs/{source}/splits/{split}/stems.zip",
            get(song_api::download_stems),
        )
        .route(
            "/media/assets/{id}",
            axum::routing::delete(media_api::remove).patch(media_api::update_asset),
        )
        .route("/media/assets/{id}/original", get(media_api::download))
        .route(
            "/media/assets/{id}/timing",
            get(timing::read).post(timing::analyse),
        )
        .route("/media/assets/{id}/peaks", get(timing::peaks))
        .route("/media/uploads/{id}/import", post(media_api::import_copy))
        .route("/media/uploads", post(media_api::create_upload))
        .route(
            "/media/uploads/{id}",
            get(media_api::upload_state)
                .put(media_api::append_chunk)
                .delete(media_api::cancel_upload)
                .layer(DefaultBodyLimit::max(media_api::CHUNK_LIMIT)),
        )
        .route("/state", get(snapshot))
        .route("/commands", post(command))
        .route("/rig/validate", post(validate))
        .route("/events", get(state_events))
        .fallback(|| async { failure(StatusCode::NOT_FOUND, "not_found") });
    let api = Router::new()
        .nest("/api/v1", api)
        .layer(DefaultBodyLimit::max(65536));
    let assistants = assistants::connection(
        shared.assistants.clone(),
        &shared.config.preset_dir,
        // Assistants call the API directly, so their requests are recorded here.
        api.clone()
            .layer(middleware::from_fn_with_state(
                shared.clone(),
                audit::capture,
            ))
            .with_state(shared.clone()),
    );
    Ok((
        api.with_state(shared.clone())
            .merge(assistants)
            .fallback_service(ui)
            .layer(middleware::from_fn(local_origin))
            // Outermost, so that requests refused above are recorded too.
            .layer(middleware::from_fn_with_state(shared, audit::capture)),
        stopped,
    ))
}

/// Hashed bundles never change, so they may be cached forever; the page and
/// every app route must revalidate so a deployed UI replaces the old bundle.
async fn ui_cache(request: Request, next: Next) -> Response {
    let immutable = request.uri().path().starts_with("/assets/");
    let mut response = next.run(request).await;
    // Client routes are served the page through ServeDir's 404 fallback.
    if response.status().is_success() || (!immutable && response.status() == StatusCode::NOT_FOUND)
    {
        response.headers_mut().insert(
            axum::http::header::CACHE_CONTROL,
            axum::http::HeaderValue::from_static(if immutable {
                "public, max-age=31536000, immutable"
            } else {
                "no-cache"
            }),
        );
    }
    response
}

async fn local_origin(request: Request, next: Next) -> Response {
    let host = request
        .headers()
        .get("host")
        .and_then(|h| h.to_str().ok())
        .unwrap_or("");
    let local = |host: &str| {
        host == "localhost"
            || host == "127.0.0.1"
            || host == "[::1]"
            || host.starts_with("localhost:")
            || host.starts_with("127.0.0.1:")
            || host.starts_with("[::1]:")
    };
    if !local(host) {
        return failure(StatusCode::FORBIDDEN, "local_host_required");
    }
    if let Some(origin) = request.headers().get("origin") {
        let allowed = origin
            .to_str()
            .ok()
            .and_then(|o| o.strip_prefix("http://"))
            .is_some_and(|o| !o.contains('/') && local(o));
        if !allowed {
            return failure(StatusCode::FORBIDDEN, "origin_rejected");
        }
    }
    next.run(request).await
}
fn failure(status: StatusCode, error: &str) -> Response {
    (
        status,
        Json(ApiError {
            error: error.into(),
            code: ErrorCode::of(status, error),
        }),
    )
        .into_response()
}
async fn health(State(shared): State<Arc<Shared>>) -> Json<Capabilities> {
    Json(Capabilities {
        protocol: 1,
        version: env!("CARGO_PKG_VERSION").into(),
        audio_available: false,
        native_editor: shared.native.lock().await.is_some(),
        build: Build {
            commit: option_env!("OXIDAL_BUILD_COMMIT").map(Into::into),
            modified: option_env!("OXIDAL_BUILD_MODIFIED") == Some("1"),
        },
        midi_transport: if shared.config.simulator {
            "simulator"
        } else if cfg!(all(target_os = "linux", feature = "alsa"))
            && shared.config.rig_worker.is_some()
        {
            "alsa-raw-midi-scenes"
        } else {
            "disabled"
        }
        .into(),
    })
}
async fn snapshot(State(shared): State<Arc<Shared>>) -> Json<Snapshot> {
    Json(shared.control.lock().await.snapshot())
}
async fn validate(body: Result<Json<Rig>, JsonRejection>) -> Response {
    match body {
        Ok(Json(rig)) => Json(rig.validate()).into_response(),
        Err(e) => failure(e.status(), "invalid_json"),
    }
}
async fn command(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<Command>, JsonRejection>,
) -> Response {
    let command = match body {
        Ok(Json(c)) => c,
        Err(e) => return failure(e.status(), "invalid_json"),
    };
    let persist = matches!(command.action, Action::Mappings { .. });
    let mut control = shared.control.lock().await;
    if let Some(state) = control.expire_edit(std::time::Instant::now()) {
        shared.events.send_replace(state);
    }
    let mut candidate = control.clone();
    match candidate.apply(command, shared.config.simulator) {
        Ok(state) => {
            if persist {
                // Atomic visibility; full power-loss durability remains appliance qualification work.
                let path = &shared.config.mapping_path;
                let result = (|| -> Result<(), Box<dyn std::error::Error>> {
                    if let Some(parent) = path.parent() {
                        std::fs::create_dir_all(parent)?;
                    }
                    let temporary = path.with_extension("json.tmp");
                    let bytes = serde_json::to_vec_pretty(&state.mappings)?;
                    std::fs::write(&temporary, bytes)?;
                    std::fs::rename(temporary, path)?;
                    Ok(())
                })();
                if result.is_err() {
                    return failure(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "mapping_persistence_failed",
                    );
                }
            }
            let changed = control.snapshot().revision != state.revision;
            *control = candidate;
            if changed {
                shared.events.send_replace(state.clone());
            }
            Json(state).into_response()
        }
        Err(e) => failure(
            if e == "revision_conflict" || e == "session_conflict" || e.starts_with("edit_") {
                StatusCode::CONFLICT
            } else {
                StatusCode::UNPROCESSABLE_ENTITY
            },
            &e,
        ),
    }
}
/// One event stream per browser tab: device state (`state`), the backing
/// player (`player`) and bank loading (`bank`), so a few open tabs never
/// exhaust the browser's connections to the device.
async fn state_events(State(shared): State<Arc<Shared>>) -> impl IntoResponse {
    let mut midi = shared.midi_action.subscribe();
    let mut receiver = shared.events.subscribe();
    let mut monitor = shared.monitor.clone();
    let mut lifecycle = monitor.borrow_and_update().lifecycle_key();
    let mut player = shared.player.subscribe();
    let mut venue = shared.venues.subscribe();
    let mut capture = shared.captures.subscribe();
    let mut bank = shared.rig_playback.loading().clone();
    let mut shutdown = shared.config.shutdown.clone();
    let stream = async_stream::stream! {
        let mut bank_changed = true;
        let mut midi_changed = true;
        let mut state_changed = true;
        let mut player_changed = true;
        let mut venue_changed = true;
        let mut capture_changed = true;
        loop {
            if state_changed {
                let snapshot=receiver.borrow_and_update().clone();
                let event=Event::default().event("state").id(snapshot.revision.to_string()).json_data(snapshot).expect("finite validated snapshot");
                yield Ok::<Event,Infallible>(event);
            }
            if player_changed {
                let snapshot = player.borrow_and_update().clone();
                let event = Event::default().event("player").json_data(snapshot).expect("finite player snapshot");
                yield Ok::<Event,Infallible>(event);
            }
            if venue_changed {
                let snapshot = venue.borrow_and_update().clone();
                let event = Event::default().event("venue").json_data(snapshot).expect("finite venue state");
                yield Ok::<Event,Infallible>(event);
            }
            if capture_changed {
                let snapshot = capture.borrow_and_update().clone();
                let event = Event::default().event("capture").json_data(snapshot).expect("finite capture state");
                yield Ok::<Event,Infallible>(event);
            }
            if midi_changed {
                let snapshot = midi.borrow_and_update().clone();
                yield Ok::<Event,Infallible>(Event::default().event("midi-action").json_data(snapshot).expect("serializable MIDI action"));
            }
            midi_changed = false;
            if bank_changed {
                let snapshot = bank.borrow_and_update().clone();
                yield Ok::<Event,Infallible>(Event::default().event("bank").json_data(snapshot).expect("serializable bank progress"));
            }
            bank_changed = false;
            tokio::select! {
                changed = bank.changed() => {
                    if changed.is_err() { break; }
                    bank_changed = true;
                    (state_changed, player_changed, venue_changed, capture_changed) = (false, false, false, false);
                },
                changed = monitor.changed() => {
                    if changed.is_err() { break; }
                    (state_changed, player_changed, venue_changed, capture_changed) = (false, false, false, false);
                    let next = monitor.borrow_and_update().lifecycle_key();
                    if next != lifecycle {
                        lifecycle = next;
                        yield Ok::<Event, Infallible>(Event::default().event("lifecycle").data("refresh"));
                    }
                },
                changed = midi.changed() => {
                    if changed.is_err() { break; }
                    midi_changed = true;
                    (state_changed, player_changed, venue_changed, capture_changed) = (false, false, false, false);
                },
                changed = receiver.changed() => {
                    if changed.is_err() { break; }
                    (state_changed, player_changed, venue_changed, capture_changed) = (true, false, false, false);
                },
                changed = player.changed() => {
                    if changed.is_err() { break; }
                    (state_changed, player_changed, venue_changed, capture_changed) = (false, true, false, false);
                },
                changed = venue.changed() => {
                    if changed.is_err() { break; }
                    (state_changed, player_changed, venue_changed, capture_changed) = (false, false, true, false);
                },
                changed = capture.changed() => {
                    if changed.is_err() { break; }
                    (state_changed, player_changed, venue_changed, capture_changed) = (false, false, false, true);
                },
                _ = async {
                    match shutdown.as_mut() {
                        Some(signal) => { let _ = signal.changed().await; },
                        None => std::future::pending::<()>().await,
                    }
                } => break,
            }
        }
    };
    Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(10)))
}

/// Enforces the PoC's loopback boundary before starting a listener.
/// @see docs/architecture.md
pub fn validate_address(address: SocketAddr) -> Result<SocketAddr, String> {
    if !address.ip().is_loopback() {
        return Err("PoC listens on loopback only; LAN authorization is not implemented".into());
    }
    Ok(address)
}

#[cfg(test)]
mod error_code_tests {
    use super::{ErrorCode, StatusCode};

    #[test]
    fn every_failure_gets_one_stable_kind() {
        let of = |code: u16, text: &str| ErrorCode::of(StatusCode::from_u16(code).unwrap(), text);
        assert_eq!(of(422, "Invalid rig"), ErrorCode::Invalid);
        assert_eq!(of(404, "Missing"), ErrorCode::NotFound);
        assert_eq!(of(409, "Session changed"), ErrorCode::Conflict);
        assert_eq!(
            of(409, "Preset library operation already in progress"),
            ErrorCode::Busy
        );
        assert_eq!(of(423, "Protect is on."), ErrorCode::Locked);
        assert_eq!(of(503, "Monitoring unavailable"), ErrorCode::Unavailable);
        assert_eq!(of(504, "Worker timed out"), ErrorCode::Timeout);
        assert_eq!(of(500, "No space left on device"), ErrorCode::Storage);
        assert_eq!(of(500, "Worker crashed"), ErrorCode::Internal);
    }
}
