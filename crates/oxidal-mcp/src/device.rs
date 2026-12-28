// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! The connection to one Oxidal device: its own API, called directly inside the
//! device's server, or over HTTP or SSH during development.
use serde_json::Value;
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Arc,
    time::Duration,
};

const LARGEST_REPLY: u64 = 64 * 1024 * 1024;

/// Sends one API request inside the server: method, path and body in, status
/// and body out.
pub type Direct =
    Arc<dyn Fn(&str, &str, Option<String>) -> Result<(u16, String), String> + Send + Sync>;

/// Where the tools find the device and its files.
#[derive(Clone, Default)]
pub struct Setup {
    pub direct: Option<Direct>,
    /// What the player liked and disliked.
    pub taste: PathBuf,
    /// The folder of downloaded captures, whose names the API does not give.
    pub models: Option<PathBuf>,
}
impl std::fmt::Debug for Setup {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Setup")
            .field("taste", &self.taste)
            .field("models", &self.models)
            .finish_non_exhaustive()
    }
}
impl Setup {
    pub fn from_env() -> Result<Self, String> {
        let home = std::env::var_os("HOME").ok_or("HOME is not set")?;
        Ok(Self {
            direct: None,
            taste: PathBuf::from(home).join(".config/oxidal/taste.md"),
            models: None,
        })
    }
}

enum Way {
    Direct(Direct),
    Http { base: String, agent: ureq::Agent },
}
pub struct Device {
    way: Way,
    pub(crate) recording: Option<PathBuf>,
    models: Option<PathBuf>,
    tunnel: Option<Child>,
    ssh: Option<String>,
}
impl std::fmt::Debug for Device {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Device")
            .field("ssh", &self.ssh)
            .finish_non_exhaustive()
    }
}
impl Drop for Device {
    fn drop(&mut self) {
        if let Some(mut tunnel) = self.tunnel.take() {
            let _ = tunnel.kill();
            let _ = tunnel.wait();
        }
    }
}
impl Device {
    /// `OXIDAL_URL` uses an address on this computer. Otherwise `OXIDAL_SSH`
    /// names the device, such as `oxidal-admin@oxidal.local`.
    pub fn connect(setup: &Setup) -> Result<Self, String> {
        if let Some(direct) = &setup.direct {
            return Ok(Self {
                recording: None,
                way: Way::Direct(direct.clone()),
                models: setup.models.clone(),
                tunnel: None,
                ssh: None,
            });
        }
        let config = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(90)))
            .build();
        let agent = ureq::Agent::new_with_config(config);
        if let Ok(url) = std::env::var("OXIDAL_URL") {
            let local = ["http://127.0.0.1:", "http://localhost:"]
                .iter()
                .any(|p| url.starts_with(p));
            if !local {
                return Err("OXIDAL_URL must be an address on this computer".into());
            }
            return Ok(Self {
                recording: None,
                way: Way::Http {
                    base: url.trim_end_matches('/').into(),
                    agent,
                },
                models: None,
                tunnel: None,
                ssh: None,
            });
        }
        let host = std::env::var("OXIDAL_SSH")
            .map_err(|_| "Set OXIDAL_SSH to the device, such as oxidal-admin@oxidal.local")?;
        if host.starts_with('-') {
            return Err("OXIDAL_SSH is not a device name".into());
        }
        let port = TcpListener::bind("127.0.0.1:0")
            .and_then(|l| l.local_addr())
            .map_err(|e| e.to_string())?
            .port();
        let mut tunnel = Command::new("ssh")
            .args([
                "-N",
                "-o",
                "BatchMode=yes",
                "-o",
                "ConnectTimeout=10",
                "-o",
                "ExitOnForwardFailure=yes",
                "-o",
                "ServerAliveInterval=15",
                "-L",
            ])
            .arg(format!("127.0.0.1:{port}:127.0.0.1:3210"))
            .arg(&host)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Cannot start ssh: {e}"))?;
        for _ in 0..60 {
            if TcpStream::connect(("127.0.0.1", port)).is_ok() {
                return Ok(Self {
                    recording: None,
                    way: Way::Http {
                        base: format!("http://127.0.0.1:{port}"),
                        agent,
                    },
                    models: None,
                    tunnel: Some(tunnel),
                    ssh: Some(host),
                });
            }
            if tunnel.try_wait().is_ok_and(|s| s.is_some()) {
                break;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        let _ = tunnel.kill();
        let _ = tunnel.wait();
        let mut why = String::new();
        if let Some(mut errors) = tunnel.stderr.take() {
            let _ = errors.read_to_string(&mut why);
        }
        Err(format!(
            "Cannot reach {host}. {}",
            why.lines().last().unwrap_or("Is it switched on?")
        ))
    }
    /// Oxidal takes one Library change at a time and refuses a second before
    /// it writes anything, so that one is safe to send again.
    fn send(&self, method: &str, path: &str, body: Option<String>) -> Result<Value, String> {
        let mut left = 12;
        loop {
            match self.send_once(method, path, body.clone()) {
                Err(why) if left > 0 && why == "Preset library operation already in progress" => {
                    left -= 1;
                    std::thread::sleep(std::time::Duration::from_millis(500));
                }
                answer => return answer,
            }
        }
    }
    fn send_once(&self, method: &str, path: &str, body: Option<String>) -> Result<Value, String> {
        let at = format!("/api/v1/{path}");
        let (status, text) = match &self.way {
            Way::Direct(direct) => direct(method, &at, body)?,
            Way::Http { base, agent } => {
                let url = format!("{base}{at}");
                let reply = match body {
                    None => agent.get(url).call(),
                    Some(body) => if method == "PUT" {
                        agent.put(url)
                    } else {
                        agent.post(url)
                    }
                    .header("Content-Type", "application/json")
                    .send(body),
                };
                let mut reply = reply.map_err(|e| format!("{path}: {e}"))?;
                let text = reply
                    .body_mut()
                    .with_config()
                    .limit(LARGEST_REPLY)
                    .read_to_string()
                    .map_err(|e| format!("{path}: {e}"))?;
                (reply.status().as_u16(), text)
            }
        };
        let value: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        if (200..300).contains(&status) {
            return Ok(value);
        }
        // The device says this of a preset that was removed or never existed.
        if method == "GET" && path.starts_with("presets/rigs/") && ![409, 429].contains(&status) {
            return Err(
                "No preset with that revision could be opened. Use find_preset for the present one."
                    .into(),
            );
        }
        Err(value["error"].as_str().map_or_else(
            || format!("Oxidal answered {status} to {path}"),
            str::to_owned,
        ))
    }
    pub fn get(&self, path: &str) -> Result<Value, String> {
        self.send("GET", path, None)
    }
    pub fn post(&self, path: &str, body: &Value) -> Result<Value, String> {
        crate::session::write(self, path, body, || {
            self.send("POST", path, Some(body.to_string()))
        })
    }
    pub fn put(&self, path: &str, body: &Value) -> Result<Value, String> {
        crate::session::write(self, path, body, || {
            self.send("PUT", path, Some(body.to_string()))
        })
    }
    /// Every page of a list that uses `next` as its cursor.
    pub fn pages(&self, path: &str, field: &str) -> Result<Vec<Value>, String> {
        let mut all = Vec::new();
        let mut next: Option<String> = None;
        for _ in 0..200 {
            let mark = if path.contains('?') { '&' } else { '?' };
            let page = self.get(&match &next {
                Some(id) => format!("{path}{mark}after={id}"),
                None => path.to_owned(),
            })?;
            all.extend(page[field].as_array().cloned().unwrap_or_default());
            next = page["next"].as_str().map(str::to_owned);
            if next.is_none() {
                break;
            }
        }
        Ok(all)
    }
    /// The API does not say which file each TONE3000 model is, so names such
    /// as "Drive 2" are read from the device. Without them, tools still work.
    pub fn model_names(&self) -> Vec<Value> {
        let lines = |held: &[u8]| {
            BufReader::new(held)
                .lines()
                .map_while(Result::ok)
                .filter_map(|line| serde_json::from_str(&line).ok())
                .collect()
        };
        if let Some(folder) = &self.models {
            return std::fs::read_dir(folder)
                .into_iter()
                .flatten()
                .flatten()
                .filter_map(|e| std::fs::read(e.path().join("metadata.json")).ok())
                .filter_map(|held| serde_json::from_slice(&held).ok())
                .collect();
        }
        let Some(host) = &self.ssh else {
            return Vec::new();
        };
        let read = "sudo -n sh -c 'for f in /var/lib/oxidal/presets/audition-models/*/metadata.json; do cat \"$f\"; echo; done'";
        let Ok(output) = Command::new("ssh")
            .args(["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"])
            .arg(host)
            .arg(read)
            .stdin(Stdio::null())
            .output()
        else {
            return Vec::new();
        };
        lines(&output.stdout)
    }
}

/// A random version 4 UUID.
pub fn new_id() -> Result<String, String> {
    let mut bytes = [0u8; 16];
    std::fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut bytes))
        .map_err(|e| e.to_string())?;
    bytes[6] = bytes[6] & 0x0f | 0x40;
    bytes[8] = bytes[8] & 0x3f | 0x80;
    let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    Ok(format!(
        "{}-{}-{}-{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..]
    ))
}

/// Serialise edits to existing taste notes with new notes from an assistant.
pub fn taste_lock(path: &std::path::Path) -> std::io::Result<std::fs::File> {
    let file = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path.with_extension("taste-lock"))?;
    file.lock()?;
    Ok(file)
}

/// Adds one line to the player's own file.
pub fn add_line(path: &std::path::Path, line: &str) -> std::io::Result<()> {
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder)?;
    }
    let _lock = taste_lock(path)?;
    writeln!(
        std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)?,
        "{line}"
    )
}
