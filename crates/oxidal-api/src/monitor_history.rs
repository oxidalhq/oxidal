// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Bounded appliance history. Filesystem work never runs in a worker or meter sampler.
mod rehearsal;
use crate::{Shared, monitor::Monitoring};
use axum::{Json, extract::State, http::header, response::IntoResponse};
use rehearsal::{PlannedCue, Rehearsal};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    fs::{self, OpenOptions},
    io::{self, BufRead, BufReader, Read, Write},
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
const FILE_BYTES: u64 = 5_000_000;
const FILE_COUNT: usize = 100;
const MAX_RECORD_BYTES: usize = 16 * 1024;
const PAGE_RECORDS: usize = 720;

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Record {
    pub schema: u8,
    pub recorded_at_ms: u64,
    pub recorder_session: String,
    pub elapsed_ms: u64,
    pub audio_session: Option<String>,
    pub readings: Monitoring,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rehearsal: Option<Rehearsal>,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct History {
    pub records: Vec<Record>,
    pub interval_seconds: u64,
    pub storage_limit_bytes: u64,
    pub skipped_records: u64,
    pub dropped_samples: u64,
    pub storage_error: bool,
}
#[derive(Debug)]
pub(super) struct Journal {
    root: PathBuf,
    cue: tokio::sync::watch::Sender<Option<(String, PlannedCue)>>,
    lock: Mutex<()>,
    dropped: AtomicU64,
    failed: std::sync::atomic::AtomicBool,
}
impl Journal {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            cue: tokio::sync::watch::channel(None).0,
            lock: Mutex::new(()),
            dropped: AtomicU64::new(0),
            failed: false.into(),
        }
    }
    fn file(&self, index: usize) -> PathBuf {
        self.root.join(format!("monitor-{index}.jsonl"))
    }
    fn append(&self, record: &Record) -> io::Result<()> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| io::Error::other("history lock"))?;
        fs::create_dir_all(&self.root)?;
        let bytes = serde_json::to_vec(record)?;
        if bytes.len() >= MAX_RECORD_BYTES {
            return Err(io::Error::other("history record size"));
        }
        let size = match fs::metadata(self.file(0)) {
            Ok(m) => m.len(),
            Err(e) if e.kind() == io::ErrorKind::NotFound => 0,
            Err(e) => return Err(e),
        };
        if size + bytes.len() as u64 + 2 > FILE_BYTES {
            for index in (1..FILE_COUNT).rev() {
                match fs::rename(self.file(index - 1), self.file(index)) {
                    Ok(()) => (),
                    Err(e) if e.kind() == io::ErrorKind::NotFound => (),
                    Err(e) => return Err(e),
                }
            }
        }
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.file(0))?;
        // Separate a previous interrupted append from this complete record.
        file.write_all(b"\n")?;
        file.write_all(&bytes)?;
        file.write_all(b"\n")?;
        file.flush()
    }
    // Pin file handles and byte lengths briefly. A slow export never holds
    // the writer lock while reading, validating or sending records.
    fn files(&self, count: usize) -> io::Result<Vec<io::Take<fs::File>>> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| io::Error::other("history lock"))?;
        let mut files = Vec::new();
        for index in (0..count).rev() {
            let file = match fs::File::open(self.file(index)) {
                Ok(f) => f,
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                Err(e) => return Err(e),
            };
            let size = file.metadata()?.len().min(FILE_BYTES);
            files.push(file.take(size));
        }
        Ok(files)
    }
    fn scan(
        &self,
        files: Vec<io::Take<fs::File>>,
        mut accept: impl FnMut(Record) -> io::Result<()>,
    ) -> io::Result<History> {
        let mut skipped = 0;
        for file in files {
            for line in BufReader::new(file).split(b'\n') {
                let line = line?;
                if line.is_empty() {
                    continue;
                }
                if line.len() <= MAX_RECORD_BYTES
                    && let Ok(record) = serde_json::from_slice::<Record>(&line)
                    && record.schema == 1
                {
                    accept(record)?;
                } else {
                    skipped += 1;
                }
            }
        }
        Ok(History {
            records: vec![],
            interval_seconds: 5,
            storage_limit_bytes: FILE_BYTES * FILE_COUNT as u64,
            skipped_records: skipped,
            dropped_samples: self.dropped.load(Ordering::Relaxed),
            storage_error: self.failed.load(Ordering::Relaxed),
        })
    }
    fn read(&self) -> io::Result<History> {
        let mut page = VecDeque::new();
        // Bound dashboard work independently of total retention.
        let files =
            self.files(1 + (PAGE_RECORDS * MAX_RECORD_BYTES).div_ceil(FILE_BYTES as usize))?;
        let mut history = self.scan(files, |record| {
            if page.len() == PAGE_RECORDS {
                page.pop_front();
            }
            page.push_back(record);
            Ok(())
        })?;
        history.records = page.into();
        Ok(history)
    }
}
fn timestamp() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
/// Write transitions and faults between the regular five-second readings.
#[derive(PartialEq)]
struct Change {
    session: Option<String>,
    preset: Option<String>,
    scene: Option<String>,
    xruns: Option<u64>,
    misses: Option<u64>,
    limited: Option<u64>,
    clips: [u64; 4],
}
fn change_key(sample: &Monitoring) -> Change {
    let meter = sample.audio.unwrap_or_default();
    Change {
        session: sample.owner_session.clone(),
        preset: sample.preset.as_ref().map(|p| p.id.clone()),
        scene: sample.scene_id.clone(),
        xruns: sample.xruns,
        misses: meter.deadline_misses,
        limited: meter.limited_frames,
        clips: [
            meter.input[0].clips,
            meter.input[1].clips,
            meter.output[0].clips,
            meter.output[1].clips,
        ],
    }
}
pub(super) fn start(shared: std::sync::Weak<Shared>) {
    let Some(owner) = shared.upgrade() else {
        return;
    };
    let journal = owner.history.clone();
    let mut monitor = owner.monitor.clone();
    let player = owner.player.subscribe();
    let midi = owner.midi_action.subscribe();
    drop(owner);
    let (sender, mut receiver) = tokio::sync::mpsc::channel::<Record>(32);
    let writer = journal.clone();
    tokio::spawn(async move {
        while let Some(record) = receiver.recv().await {
            let journal = writer.clone();
            let result = tokio::task::spawn_blocking(move || journal.append(&record)).await;
            let failed = !matches!(result, Ok(Ok(())));
            writer.failed.store(failed, Ordering::Relaxed);
            if failed {
                writer.dropped.fetch_add(1, Ordering::Relaxed);
            }
        }
    });
    tokio::spawn(async move {
        let began = Instant::now();
        let session = format!("{}-{}", timestamp(), std::process::id());
        let mut previous = None;
        let mut last_write = Instant::now();
        while monitor.changed().await.is_ok() {
            let mut readings = monitor.borrow_and_update().clone();
            if readings.sequence == 0 {
                continue;
            }
            let rehearsal = journal.rehearsal(&player.borrow(), &midi.borrow());
            let key = (change_key(&readings), rehearsal.change_key());
            if previous.as_ref() == Some(&key) && last_write.elapsed() < Duration::from_millis(4900)
            {
                continue;
            }
            // Error messages may contain paths or provider data. Keep metrics only.
            readings.error = None;
            let audio_session = readings.owner_session.clone();
            let record = Record {
                schema: 1,
                recorded_at_ms: timestamp(),
                recorder_session: session.clone(),
                elapsed_ms: began.elapsed().as_millis() as u64,
                audio_session,
                readings,
                rehearsal: Some(rehearsal),
            };
            if sender.try_send(record).is_err() {
                journal.dropped.fetch_add(1, Ordering::Relaxed);
            } else {
                previous = Some(key);
                last_write = Instant::now();
            }
        }
    });
}
pub(super) async fn state(State(shared): State<Arc<Shared>>) -> impl IntoResponse {
    let journal = shared.history.clone();
    let result = tokio::task::spawn_blocking(move || journal.read()).await;
    match result {
        Ok(Ok(history)) => ([(header::CACHE_CONTROL, "no-store")], Json(history)).into_response(),
        _ => crate::failure(
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "Monitoring history is unavailable; live audio is unaffected",
        ),
    }
}

/// Download all retained, validated records; never expose corrupt raw lines or other files.
pub(super) async fn export(State(shared): State<Arc<Shared>>) -> impl IntoResponse {
    let journal = shared.history.clone();
    let snapshot = journal.clone();
    let Ok(Ok(files)) = tokio::task::spawn_blocking(move || snapshot.files(FILE_COUNT)).await
    else {
        return crate::failure(
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "Monitoring history export is unavailable",
        );
    };
    let (send, mut receive) = tokio::sync::mpsc::channel::<io::Result<Vec<u8>>>(4);
    let task = tokio::task::spawn_blocking(move || -> io::Result<()> {
        let chunk = |data| {
            send.blocking_send(Ok(data))
                .map_err(|_| io::Error::other("export closed"))
        };
        let mut buffer = br#"{"records":["#.to_vec();
        let mut first = true;
        let summary = journal.scan(files, |record| {
            if !first {
                buffer.push(b',');
            }
            first = false;
            serde_json::to_writer(&mut buffer, &record)?;
            if buffer.len() >= 65536 {
                chunk(std::mem::take(&mut buffer))?;
            }
            Ok(())
        })?;
        let mut metadata = serde_json::to_value(summary)?;
        metadata.as_object_mut().unwrap().remove("records");
        buffer.extend_from_slice(b"],");
        buffer.extend_from_slice(&serde_json::to_vec(&metadata)?[1..]);
        chunk(buffer)
    });
    let stream = async_stream::stream! {
        while let Some(piece)=receive.recv().await{yield piece;}
        if !matches!(task.await,Ok(Ok(()))){yield Err(io::Error::other("incomplete history export"));}
    };
    (
        [
            (header::CACHE_CONTROL, "no-store"),
            (header::CONTENT_TYPE, "application/json"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=monitor-history.json",
            ),
        ],
        axum::body::Body::from_stream(stream),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn changes_include_scene_and_faults_but_ignore_elapsed_frames() {
        let mut m = Monitoring {
            audio: Some(Default::default()),
            ..Default::default()
        };
        let initial = change_key(&m);
        m.audio.as_mut().unwrap().frames = 48000;
        assert!(initial == change_key(&m));
        m.scene_id = Some("scene-2".into());
        let scene = change_key(&m);
        assert!(initial != scene);
        m.audio.as_mut().unwrap().deadline_misses = Some(1);
        assert!(scene != change_key(&m));
        let late = change_key(&m);
        m.xruns = Some(1);
        assert!(late != change_key(&m));
    }
    #[test]
    fn history_survives_restart_skips_corruption_and_rotates() {
        let root = std::env::temp_dir().join(format!(
            "oxidal-monitor-{}-{}",
            std::process::id(),
            timestamp()
        ));
        let journal = Journal::new(root.clone());
        let record = Record {
            schema: 1,
            recorded_at_ms: 1,
            recorder_session: "test".into(),
            elapsed_ms: 1,
            audio_session: Some("worker".into()),
            readings: Monitoring::default(),
            rehearsal: None,
        };
        journal.append(&record).unwrap();
        OpenOptions::new()
            .append(true)
            .open(journal.file(0))
            .unwrap()
            .write_all(b"broken\n")
            .unwrap();
        let reopened = Journal::new(root.clone());
        assert_eq!(reopened.read().unwrap().records.len(), 1);
        assert_eq!(reopened.read().unwrap().skipped_records, 1);
        let snapshot = reopened.files(FILE_COUNT).unwrap();
        assert_eq!(FILE_COUNT as u64 * FILE_BYTES, 500_000_000);
        for _ in 0..=FILE_COUNT {
            OpenOptions::new()
                .write(true)
                .open(journal.file(0))
                .unwrap()
                .set_len(FILE_BYTES)
                .unwrap();
            journal.append(&record).unwrap();
        }
        assert!(!journal.file(FILE_COUNT).exists());
        assert_eq!(fs::read_dir(&root).unwrap().count(), FILE_COUNT);
        let mut seen = 0;
        reopened
            .scan(snapshot, |_| {
                seen += 1;
                Ok(())
            })
            .unwrap();
        assert_eq!(seen, 1);
        fs::remove_dir_all(root).unwrap();
    }
}
