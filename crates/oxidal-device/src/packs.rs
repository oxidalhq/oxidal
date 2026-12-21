// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Fixed Debian effect-pack administration. Browser input never becomes a package name.
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{process::Stdio, time::Duration};
use tokio::{process::Command, task::JoinHandle};

mod installed;
pub use installed::{ManifestOwners, copyright};
#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PackAction {
    Install,
    Remove,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct EffectPack {
    pub id: String,
    pub name: String,
    pub website: String,
    pub package: String,
    pub size_mib: u16,
    pub usable_plugins: u16,
    pub installed: bool,
    pub version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub copyright_available: Option<bool>,
    pub qualification: String,
}

impl EffectPack {
    /// Older device services omit the file status. Use the same fixed source as the download.
    pub async fn check_copyright(&mut self) {
        if self.installed
            && self.copyright_available.is_none()
            && let Some(spec) = SPECS.iter().find(|spec| spec.id == self.id)
        {
            self.copyright_available = Some(
                installed::package_copyright(spec.package.into())
                    .await
                    .is_some(),
            );
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PackJob {
    pub pack: String,
    pub action: PackAction,
    pub phase: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PackState {
    pub available: bool,
    pub audio_running: bool,
    pub storage_writable: bool,
    pub packs: Vec<EffectPack>,
    pub job: Option<PackJob>,
    pub message: String,
}

#[derive(Clone, Copy)]
struct Spec {
    id: &'static str,
    name: &'static str,
    website: &'static str,
    package: &'static str,
    size_mib: u16,
    usable_plugins: u16,
    qualification: &'static str,
}

const SPECS: [Spec; 10] = [
    Spec {
        id: "guitarix",
        name: "Guitarix",
        website: "https://guitarix.org/",
        package: "guitarix-lv2",
        size_mib: 20,
        usable_plugins: 70,
        qualification: "ARM64 harness; two isolated exceptions",
    },
    Spec {
        id: "dragonfly",
        name: "Dragonfly Reverb",
        website: "https://github.com/michaelwillis/dragonfly-reverb",
        package: "dragonfly-reverb-lv2",
        size_mib: 9,
        usable_plugins: 4,
        qualification: "ARM64 harness",
    },
    Spec {
        id: "calf",
        name: "Calf",
        website: "https://github.com/calf-studio-gear/calf",
        package: "calf-plugins",
        size_mib: 23,
        usable_plugins: 37,
        qualification: "ARM64 harness",
    },
    Spec {
        id: "invada",
        name: "Invada Studio",
        website: "https://launchpad.net/invada-studio",
        package: "invada-studio-plugins-lv2",
        size_mib: 3,
        usable_plugins: 14,
        qualification: "ARM64 harness",
    },
    Spec {
        id: "x42",
        name: "x42",
        website: "https://www.x42-plugins.com/x42/",
        package: "x42-plugins",
        size_mib: 10,
        usable_plugins: 44,
        qualification: "ARM64 harness; resource effects excluded",
    },
    Spec {
        id: "mda",
        name: "MDA",
        website: "https://gitlab.com/drobilla/mda-lv2",
        package: "mda-lv2",
        size_mib: 5,
        usable_plugins: 31,
        qualification: "ARM64 harness",
    },
    Spec {
        id: "swh",
        name: "SWH",
        website: "http://plugin.org.uk/",
        package: "swh-lv2",
        size_mib: 3,
        usable_plugins: 78,
        qualification: "ARM64 harness and this Pi",
    },
    Spec {
        id: "fomp",
        name: "FOMP",
        website: "https://drobilla.net/software/fomp/",
        package: "fomp",
        size_mib: 2,
        usable_plugins: 4,
        qualification: "ARM64 harness",
    },
    Spec {
        id: "zam",
        name: "ZamAudio",
        website: "https://www.zamaudio.com/",
        package: "zam-plugins",
        size_mib: 8,
        usable_plugins: 12,
        qualification: "ARM64 harness and this Pi",
    },
    Spec {
        id: "dpf",
        name: "DISTRHO Ports",
        website: "https://github.com/DISTRHO/DPF-Plugins",
        package: "dpf-plugins-lv2",
        size_mib: 10,
        usable_plugins: 9,
        qualification: "ARM64 harness and this Pi",
    },
];

pub fn known(id: &str) -> bool {
    SPECS.iter().any(|spec| spec.id == id)
}

pub fn catalog() -> Vec<EffectPack> {
    SPECS
        .iter()
        .map(|spec| EffectPack {
            id: spec.id.into(),
            name: spec.name.into(),
            website: spec.website.into(),
            package: spec.package.into(),
            size_mib: spec.size_mib,
            usable_plugins: spec.usable_plugins,
            installed: false,
            version: None,
            copyright_available: None,
            qualification: spec.qualification.into(),
        })
        .collect()
}

#[derive(Debug)]
struct Active {
    pack: &'static str,
    action: PackAction,
    task: JoinHandle<Result<(), &'static str>>,
}

#[derive(Debug, Default)]
pub struct Manager {
    active: Option<Active>,
    message: String,
}

impl Manager {
    /// Check owned work without querying the installed plugin inventory.
    pub async fn busy(&mut self) -> bool {
        self.finish().await;
        self.active.is_some()
    }
    pub async fn start(&mut self, id: &str, action: PackAction) -> Result<(), &'static str> {
        self.finish().await;
        match crate::storage::current_mode() {
            Ok(crate::storage::StorageMode::Unlocked) => {}
            Ok(crate::storage::StorageMode::Locked) => {
                return Err("Unlock storage and restart before changing effect packs");
            }
            Err(_) => return Err("Cannot verify writable system storage"),
        }
        if self.active.is_some() {
            return Err("Another effect-pack change is already running");
        }
        let spec = SPECS
            .iter()
            .find(|spec| spec.id == id)
            .ok_or("Unknown effect pack")?;
        let package = spec.package;
        self.message = match action {
            PackAction::Install => format!("Installing {}", spec.name),
            PackAction::Remove => format!("Removing {}", spec.name),
        };
        self.active = Some(Active {
            pack: spec.id,
            action,
            task: tokio::spawn(async move { change(package, action).await }),
        });
        Ok(())
    }

    pub async fn state(&mut self) -> PackState {
        self.finish().await;
        let available = cfg!(target_os = "linux")
            && std::path::Path::new("/usr/bin/apt-get").is_file()
            && std::path::Path::new("/usr/bin/dpkg-query").is_file();
        let mut packs = catalog();
        for pack in &mut packs {
            pack.version = installed_version(&pack.package).await;
            pack.installed = pack.version.is_some();
            pack.check_copyright().await;
        }
        PackState {
            available,
            audio_running: false,
            storage_writable: matches!(
                crate::storage::current_mode(),
                Ok(crate::storage::StorageMode::Unlocked)
            ),
            packs,
            job: self.active.as_ref().map(|active| PackJob {
                pack: active.pack.into(),
                action: active.action,
                phase: "running".into(),
            }),
            message: if available {
                self.message.clone()
            } else {
                "Effect-pack administration is unavailable on this host".into()
            },
        }
    }

    async fn finish(&mut self) {
        if !self
            .active
            .as_ref()
            .is_some_and(|active| active.task.is_finished())
        {
            return;
        }
        let active = self.active.take().expect("finished task exists");
        self.message = match active.task.await {
            Ok(Ok(())) => match active.action {
                PackAction::Install => "Effect pack installed".into(),
                PackAction::Remove => "Effect pack removed".into(),
            },
            Ok(Err(error)) => error.into(),
            Err(_) => "Effect-pack job failed".into(),
        };
    }
}

async fn installed_version(package: &str) -> Option<String> {
    let value = installed::query(
        &["-W", "-f=${db:Status-Status} ${Version}", "--", package],
        1024,
    )
    .await?;
    value.trim().strip_prefix("installed ").map(str::to_owned)
}

async fn change(package: &str, action: PackAction) -> Result<(), &'static str> {
    let verb = match action {
        PackAction::Install => "install",
        PackAction::Remove => "remove",
    };
    let mut child = Command::new("/usr/bin/nice")
        .args([
            "-n",
            "19",
            "/usr/bin/ionice",
            "-c",
            "3",
            "/usr/bin/apt-get",
            verb,
            "-y",
            "--no-install-recommends",
            package,
        ])
        .env("DEBIAN_FRONTEND", "noninteractive")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::inherit())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| "Cannot start the package manager")?;
    let status = tokio::time::timeout(Duration::from_secs(30 * 60), child.wait())
        .await
        .map_err(|_| "Effect-pack change timed out")?
        .map_err(|_| "Package manager failed")?;
    if status.success() {
        Ok(())
    } else {
        Err("Effect-pack change failed; check the network and package service")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn busy_checks_only_owned_work_and_reaps_a_completed_task() {
        let mut manager = Manager::default();
        assert!(!manager.busy().await);
        manager.active = Some(Active {
            pack: "fomp",
            action: PackAction::Install,
            task: tokio::spawn(std::future::pending()),
        });
        assert!(
            tokio::time::timeout(Duration::from_millis(100), manager.busy())
                .await
                .unwrap()
        );
        manager.active.take().unwrap().task.abort();
        manager.active = Some(Active {
            pack: "fomp",
            action: PackAction::Install,
            task: tokio::spawn(async { Ok(()) }),
        });
        while !manager.active.as_ref().unwrap().task.is_finished() {
            tokio::task::yield_now().await;
        }
        assert!(!manager.busy().await);
        assert_eq!(manager.message, "Effect pack installed");
    }

    #[test]
    fn allowlist_has_only_qualified_nonempty_packs() {
        assert_eq!(SPECS.len(), 10);
        assert!(SPECS.iter().all(|pack| pack.usable_plugins > 0));
        assert!(SPECS.iter().all(|pack| pack.website.starts_with("http")));
        assert!(known("swh"));
        assert!(!known("lsp"));
        assert!(!known("../swh-lv2"));
    }

    #[tokio::test]
    #[cfg(target_os = "linux")]
    #[ignore = "requires root, apt and an explicitly disposable Debian host"]
    async fn disposable_fomp_install_remove_roundtrip() {
        assert_eq!(std::env::var("OXIDAL_TEST_PACKS").as_deref(), Ok("1"));
        assert!(installed_version("fomp").await.is_none());
        change("fomp", PackAction::Install).await.unwrap();
        assert!(installed_version("fomp").await.is_some());
        change("fomp", PackAction::Remove).await.unwrap();
        assert!(installed_version("fomp").await.is_none());
    }
}
