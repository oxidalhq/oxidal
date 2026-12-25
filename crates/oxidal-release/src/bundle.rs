// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Build and pack one complete Linux bundle for this computer's processor.
//! See os/README.md.
use crate::{
    appliance::{self, command},
    licences,
};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const BINARIES: &[&str] = &[
    "oxidald",
    "oxidal-device-service",
    "oxidal-debug-service",
    "oxidal-terminal-service",
    "oxidal-preset-seed",
    "oxidal-native-worker",
    "oxidal-audio-worker",
    "oxidal-graph-worker",
    "oxidal-rig-worker",
];
pub const FEATURES: &str =
    "oxidal-api/alsa,oxidal-tone3000/audio-worker,oxidal-lv2/worker,oxidal-engine/worker";
/// Oxidal's own Rust effects. See docs/native-effects.md.
const RUST_EFFECTS: &[&str] = &[
    "bloom", "sustain", "echo", "motion", "moment", "fuzz", "wah", "filter",
];
const FILES: &[(&str, &str)] = &[
    ("LICENSE", "LICENSE"),
    ("NOTICE", "NOTICE"),
    ("THIRD_PARTY.md", "THIRD_PARTY.md"),
    ("native/tone3000/sources.json", "native-sources.json"),
    (
        "native/tone3000/NOTICE-split.md",
        "licenses/PiPedal-split.md",
    ),
    // The adapter library compiles TONE3000 and nam-a2-engine source (both MIT).
    (
        "native/tone3000/LICENSE-TONE3000",
        "licenses/TONE3000-LICENSE",
    ),
    (
        "native/tone3000/LICENSE-NAM-A2-ENGINE",
        "licenses/nam-a2-engine-LICENSE",
    ),
    ("os/scripts/provision.py", "os/provision.py"),
    (
        "os/scripts/development_deploy.py",
        "os/scripts/development_deploy.py",
    ),
];
const FOLDERS: &[(&str, &str)] = &[
    ("licenses/artwork-https", "licenses/artwork-https"),
    ("licenses/terminal", "licenses/terminal"),
    ("licenses/symphonia", "licenses/symphonia"),
    ("apps/web/dist", "ui"),
    ("os/config", "os/config"),
    ("os/manifests", "os/manifests"),
];

/// The source commit, and whether uncommitted changes are included. Build
/// containers have no Git checkout, so they receive both as variables.
pub struct Identity {
    commit: String,
    modified: bool,
}
impl Identity {
    pub fn read() -> Result<Self> {
        if let (Ok(commit), Ok(modified)) = (
            env::var("OXIDAL_BUILD_COMMIT"),
            env::var("OXIDAL_BUILD_MODIFIED"),
        ) {
            return Ok(Self {
                commit,
                modified: modified != "0",
            });
        }
        Ok(Self {
            commit: output(Command::new("git").args(["rev-parse", "HEAD"]))?,
            modified: !output(Command::new("git").args(["status", "--porcelain"]))?.is_empty(),
        })
    }
    pub fn require_clean(&self, allow_modified: bool) -> Result<()> {
        if self.modified && !allow_modified {
            return Err(
                "Commit your changes first, or use --allow-modified for a test build.".into(),
            );
        }
        Ok(())
    }
    pub fn variables(&self) -> [(&'static str, &str); 2] {
        [
            ("OXIDAL_BUILD_COMMIT", &self.commit),
            (
                "OXIDAL_BUILD_MODIFIED",
                if self.modified { "1" } else { "0" },
            ),
        ]
    }
}

fn output(cmd: &mut Command) -> Result<String> {
    let output = cmd.output()?;
    if !output.status.success() {
        return Err(format!("Failed: {cmd:?}").into());
    }
    Ok(String::from_utf8(output.stdout)?.trim().to_owned())
}
fn first_line(program: &str) -> Result<String> {
    let text = output(Command::new(program).arg("--version"))?;
    Ok(text.lines().next().unwrap_or_default().to_owned())
}
fn copy(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to.parent().ok_or("Invalid destination")?)?;
    fs::copy(from, to).map_err(|error| format!("{}: {error}", from.display()))?;
    Ok(())
}
fn copy_folder(from: &Path, to: &Path) -> Result<()> {
    for entry in fs::read_dir(from).map_err(|error| format!("{}: {error}", from.display()))? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_folder(&entry.path(), &target)?;
        } else {
            copy(&entry.path(), &target)?;
        }
    }
    Ok(())
}

/// Whether a program still names a folder in somebody's home directory.
fn has_private_path(program: &[u8]) -> bool {
    [b"/Users/".as_slice(), b"/home/"].iter().any(|prefix| {
        program
            .windows(prefix.len())
            .enumerate()
            .filter(|(_, part)| part == prefix)
            .any(|(at, _)| {
                let rest = &program[at + prefix.len()..];
                let name = rest
                    .iter()
                    .take_while(|c| c.is_ascii_alphanumeric() || b"_.-".contains(c))
                    .count();
                name > 0 && rest.get(name) == Some(&b'/')
            })
    })
}

/// Build one CMake effect, run its tests and add its LV2 bundle.
fn cmake_effect(name: &str, options: &[String], staging: &Path) -> Result<()> {
    let build = PathBuf::from(format!(".local/{name}-appliance"));
    command(
        Command::new("cmake")
            .args(["-S", &format!("native/{name}"), "-B"])
            .arg(&build)
            .arg("-DCMAKE_BUILD_TYPE=Release")
            .args(options),
    )?;
    command(
        Command::new("cmake")
            .arg("--build")
            .arg(&build)
            .args(["--parallel", "2"]),
    )?;
    command(
        Command::new("ctest")
            .arg("--test-dir")
            .arg(&build)
            .arg("--output-on-failure"),
    )?;
    let bundle = format!("oxidal-{name}.lv2");
    copy_folder(&build.join(&bundle), &staging.join("lv2").join(&bundle))
}

pub fn build(args: &[String]) -> Result<()> {
    let allow_modified = match args {
        [] => false,
        [flag] if flag == "--allow-modified" => true,
        _ => return Err("Usage: bundle [--allow-modified]".into()),
    };
    let (target, name) = if cfg!(all(target_os = "linux", target_arch = "aarch64")) {
        ("linux-arm64", "oxidal-linux-arm64-appliance")
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        ("linux-x64", "oxidal-linux-x64")
    } else {
        return Err("Bundles are built on Linux. Use build-linux on other computers.".into());
    };
    super::versions::check()?;
    let identity = Identity::read()?;
    identity.require_clean(allow_modified)?;

    let root = env::current_dir()?;
    let release = root
        .join(env::var_os("CARGO_TARGET_DIR").unwrap_or_else(|| "target".into()))
        .join("release");
    let adapter = env::var_os("OXIDAL_TONE3000_LIB_DIR")
        .map_or_else(|| root.join(".local/tone3000/build-linux"), PathBuf::from);
    // Keep the builder's folders out of the finished programs. Encoded flags
    // support spaces in these paths.
    let home = env::var("HOME")?;
    let flags = [
        "--remap-path-prefix".to_owned(),
        format!("{home}=/build/user"),
        "--remap-path-prefix".to_owned(),
        format!("{}=/build/oxidal", root.display()),
    ]
    .join("\x1f");
    let build = |program: &str| {
        let mut command = Command::new(program);
        command
            .envs(identity.variables())
            .env("CARGO_ENCODED_RUSTFLAGS", &flags)
            .env("OXIDAL_TONE3000_LIB_DIR", &adapter)
            .env("OXIDAL_TONE3000_RELOCATABLE", "1");
        command
    };

    command(build("python3").arg("native/tone3000/build.py"))?;
    command(
        build("cargo")
            .args(["build", "--locked", "--release", "--workspace", "--bins"])
            .args(["--features", FEATURES]),
    )?;
    command(build("pnpm").args(["--dir", "apps/web", "build"]))?;

    let destination = env::var_os("OXIDAL_ARTIFACT_DIR")
        .map_or_else(|| root.join(".local/artifacts"), Into::into);
    let staging = destination.join(name);
    if staging.exists() {
        fs::remove_dir_all(&staging)?;
    }
    fs::create_dir_all(&staging)?;
    for (from, to) in FILES {
        copy(Path::new(from), &staging.join(to))?;
    }
    for (from, to) in FOLDERS {
        copy_folder(Path::new(from), &staging.join(to))?;
    }
    licences::write(&staging.join("licenses/dependencies"))?;
    for binary in BINARIES {
        let installed = staging.join("bin").join(binary);
        copy(&release.join(binary), &installed)?;
        if has_private_path(&fs::read(&installed)?) {
            return Err(format!("{binary} contains a private build path").into());
        }
    }
    copy(
        &adapter.join("liboxidal_tone3000.so"),
        &staging.join("lib/liboxidal_tone3000.so"),
    )?;
    copy(
        &adapter.join("qualification-build.json"),
        &staging.join("native-build.json"),
    )?;
    appliance::stage(&staging)?;

    command(
        build("cargo")
            .args(["build", "--locked", "--release", "--lib"])
            .args(
                RUST_EFFECTS
                    .iter()
                    .map(|effect| format!("-poxidal-{effect}")),
            ),
    )?;
    for effect in RUST_EFFECTS {
        let source = PathBuf::from(format!("crates/oxidal-{effect}"));
        let bundle = staging.join(format!("lv2/oxidal-{effect}.lv2"));
        let library = format!("oxidal_{effect}.so");
        copy(
            &release.join(format!("lib{library}")),
            &bundle.join(&library),
        )?;
        for file in ["manifest.ttl", &format!("{effect}.ttl")] {
            copy(&source.join("lv2").join(file), &bundle.join(file))?;
        }
        copy(&source.join("NOTICE"), &bundle.join("NOTICE"))?;
    }
    cmake_effect("hold", &[], &staging)?;
    cmake_effect("swell", &[], &staging)?;
    let source = root.join(".local/tone3000/source");
    cmake_effect(
        "pitch",
        &[
            format!("-DOXIDAL_PITCH_TONE3000_SOURCE={}", source.display()),
            format!(
                "-DOXIDAL_PITCH_JUCE_SOURCE={}",
                source.join("libs/juce").display()
            ),
        ],
        &staging,
    )?;

    let mut names = BTreeSet::new();
    super::inventory(&staging, &staging, &mut names)?;
    let mut files = serde_json::Map::new();
    for name in names {
        let digest = format!("{:x}", Sha256::digest(fs::read(staging.join(&name))?));
        files.insert(name, digest.into());
    }
    let version = env!("CARGO_PKG_VERSION");
    let manifest = serde_json::json!({
        "format": 2,
        "files": files,
        "versions": {".": version, "apps/web": version, "os": version},
        "target": target,
        "source_revision": identity.commit,
        "working_tree": if identity.modified { "dirty" } else { "clean" },
        "toolchains": {
            "rust": first_line("rustc")?,
            "node": first_line("node")?,
            "pnpm": first_line("pnpm")?,
            "c_compiler": first_line("c++")?,
            "cmake": first_line("cmake")?,
            "system": first_line("ldd")?,
        },
        "hardware_qualified": false,
        "content": "Complete Linux bundle with isolated native and LV2 playback; hardware unqualified",
        "engine_available": true,
    });
    fs::write(
        staging.join("manifest.json"),
        serde_json::to_string_pretty(&manifest)? + "\n",
    )?;
    let count = super::verify(&staging, Some(&identity.commit))?;

    let archive = format!("{name}.tar.gz");
    command(
        Command::new("tar")
            .arg("-czf")
            .arg(destination.join(&archive))
            .arg("-C")
            .arg(&destination)
            .arg(name),
    )?;
    let digest = format!(
        "{:x}",
        Sha256::digest(fs::read(destination.join(&archive))?)
    );
    // Two processor types can share this folder, so each keeps its own record.
    fs::write(
        destination.join(format!("{name}.sha256")),
        format!("{digest}  {archive}\n"),
    )?;
    println!("Packed {archive} ({count} files). Nothing was published.");
    Ok(())
}

#[test]
fn finds_private_build_paths() {
    // Joined here because the repository check rejects such paths in source.
    for home in ["Users", "home"] {
        let program = format!("\0/{home}/someone/src/main.rs\0");
        assert!(has_private_path(program.as_bytes()));
    }
    assert!(!has_private_path(b"/build/oxidal/src/main.rs"));
    assert!(!has_private_path(b"/home/ is a folder"));
}
#[test]
fn modified_source_needs_permission() {
    let identity = Identity {
        commit: "abc".into(),
        modified: true,
    };
    assert!(identity.require_clean(false).is_err());
    assert!(identity.require_clean(true).is_ok());
    assert_eq!(identity.variables()[1].1, "1");
}
