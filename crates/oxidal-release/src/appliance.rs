// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Complete Linux package contents for ARM64 and x86-64, including the
//! optional-model runtime. See docs/media.md.
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const SPLITTER: &str = "splitter/current";
const RUNTIME_FILES: &[(&str, &str)] = &[
    ("bin/demucs-onnx", "bin/demucs-onnx"),
    ("demucs-onnx/LICENSE", "notices/demucs-onnx-LICENSE"),
    ("demucs-onnx/Cargo.lock", "notices/demucs-onnx-Cargo.lock"),
    ("onnxruntime/LICENSE", "notices/ONNX-Runtime-LICENSE"),
    (
        "onnxruntime/ThirdPartyNotices.txt",
        "notices/ONNX-Runtime-ThirdPartyNotices.txt",
    ),
    (
        "model-source-and-licence.txt",
        "notices/model-source-and-licence.txt",
    ),
    ("SHA256SUMS.models", "models/SHA256SUMS"),
];
const ONNX_FILES: &[&str] = &[
    "libonnxruntime.so.1.23.2",
    "libonnxruntime_providers_shared.so",
];
/// Official x86-64 archive for the same ONNX Runtime release as the ARM64
/// libraries in the repository. See thirdparty/demucs-onnx/README.md.
const ONNX_X64: &str = "onnxruntime-linux-x64-1.23.2";
const ONNX_X64_SHA256: &str = "1fa4dcaef22f6f7d5cd81b28c2800414350c10116f5fdd46a2160082551c5f9b";
const FLY_FILES: &[(&str, &str)] = &[
    ("LittleFly/plugin/manifest.ttl", "manifest.ttl"),
    ("LittleFly/plugin/LittleFly.ttl", "LittleFly.ttl"),
    ("LittleFly/LittleFly.so", "LittleFly.so"),
    ("LICENSE", "LICENSE"),
    ("README.md", "README.md"),
];

pub fn command(cmd: &mut Command) -> Result<()> {
    if !cmd.status()?.success() {
        return Err(format!("Failed: {cmd:?}").into());
    }
    Ok(())
}
/// Download the x86-64 runtime once and check it against the pinned digest.
fn onnx_x64() -> Result<PathBuf> {
    let cache = Path::new(".local/onnxruntime");
    let archive = cache.join(format!("{ONNX_X64}.tgz"));
    fs::create_dir_all(cache)?;
    if !archive.exists() {
        let partial = archive.with_extension("part");
        command(
            Command::new("curl")
                .args(["--fail", "--silent", "--show-error", "--location"])
                .args(["--retry", "3", "--output"])
                .arg(&partial)
                .arg(format!(
                    "https://github.com/microsoft/onnxruntime/releases/download/v1.23.2/{ONNX_X64}.tgz"
                )),
        )?;
        fs::rename(partial, &archive)?;
    }
    if format!("{:x}", Sha256::digest(fs::read(&archive)?)) != ONNX_X64_SHA256 {
        fs::remove_file(&archive)?;
        return Err("ONNX Runtime download does not match its pinned digest".into());
    }
    command(
        Command::new("tar")
            .arg("-xzf")
            .arg(&archive)
            .arg("-C")
            .arg(cache),
    )?;
    Ok(cache.join(ONNX_X64).join("lib"))
}
pub fn stage(out: &Path) -> Result<()> {
    let x64 = cfg!(target_arch = "x86_64");
    if !cfg!(target_os = "linux") || !(x64 || cfg!(target_arch = "aarch64")) {
        return Err("Linux on ARM64 or x86-64 required".into());
    }
    let source = Path::new("thirdparty/demucs-onnx");
    let fly = Path::new("thirdparty/lv2/littlefly");
    let mut make = Command::new("make");
    make.arg("-C").arg(fly.join("LittleFly")).arg("nogui");
    if x64 {
        // The Makefile otherwise picks instructions from the build computer.
        make.arg("SSE_CFLAGS=-msse2 -mfpmath=sse");
    }
    command(&mut make)?;
    let onnx = if x64 {
        onnx_x64()?
    } else {
        command(
            Command::new("sha256sum")
                .current_dir(source.join("onnxruntime"))
                .args(["--check", "SHA256SUMS"]),
        )?;
        source.join("onnxruntime/linux-aarch64")
    };
    let target = PathBuf::from(env::var_os("CARGO_TARGET_DIR").unwrap_or_else(|| "target".into()));
    command(
        Command::new("cargo")
            .args(["build", "--release", "--locked", "--target-dir"])
            .arg(&target)
            .arg("--manifest-path")
            .arg(source.join("demucs-onnx/Cargo.toml")),
    )?;
    let runtime = out.join(SPLITTER);
    for (src, dst, files) in [
        (source, runtime.clone(), RUNTIME_FILES),
        (fly, out.join("lv2/littlefly.lv2"), FLY_FILES),
    ] {
        for (from, to) in files {
            let dest = dst.join(to);
            fs::create_dir_all(dest.parent().unwrap())?;
            fs::copy(src.join(from), dest)?;
        }
    }
    fs::create_dir_all(runtime.join("lib"))?;
    for file in ONNX_FILES {
        fs::copy(onnx.join(file), runtime.join("lib").join(file))?;
    }
    fs::copy(
        target.join("release/demucs-onnx"),
        runtime.join("bin/demucs-onnx.real"),
    )?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(
            runtime.join("bin/demucs-onnx"),
            fs::Permissions::from_mode(0o755),
        )?;
    }
    command(Command::new(runtime.join("bin/demucs-onnx")).arg("--help"))
}

pub fn required() -> Vec<String> {
    let mut names: Vec<String> = [
        "bin/oxidald",
        "bin/oxidal-device-service",
        "bin/oxidal-debug-service",
        "bin/oxidal-terminal-service",
        "bin/oxidal-preset-seed",
        "bin/oxidal-native-worker",
        "bin/oxidal-audio-worker",
        "bin/oxidal-graph-worker",
        "bin/oxidal-rig-worker",
        "lib/liboxidal_tone3000.so",
        "ui/index.html",
        "splitter/current/bin/demucs-onnx.real",
        "NOTICE",
        "LICENSE",
        "THIRD_PARTY.md",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    names.extend(
        RUNTIME_FILES
            .iter()
            .map(|(_, to)| format!("{SPLITTER}/{to}")),
    );
    names.extend(
        ONNX_FILES
            .iter()
            .map(|file| format!("{SPLITTER}/lib/{file}")),
    );
    names.extend(
        FLY_FILES
            .iter()
            .map(|(_, to)| format!("lv2/littlefly.lv2/{to}")),
    );
    for effect in [
        "bloom",
        "sustain",
        "echo",
        "motion",
        "moment",
        "fuzz",
        "wah",
        "filter",
        "pitch",
        "gate",
        "compressor",
        "eq",
        "overdrive",
        "hum",
        "hold",
        "swell",
    ] {
        for file in [
            "manifest.ttl".into(),
            format!("{effect}.ttl"),
            format!("oxidal_{effect}.so"),
            "NOTICE".into(),
        ] {
            names.push(format!("lv2/oxidal-{effect}.lv2/{file}"));
        }
    }
    names
}
pub fn check(files: &serde_json::Map<String, serde_json::Value>) -> Result<()> {
    for name in required() {
        if !files.contains_key(&name) {
            return Err(format!("Missing required file: {name}").into());
        }
    }
    if files.keys().any(|p| p.ends_with(".onnx")) {
        return Err("Splitter weights must be supplied separately".into());
    }
    Ok(())
}
#[test]
fn rejects_incomplete_bundles_and_weights() {
    let mut files: serde_json::Map<_, _> = required()
        .into_iter()
        .map(|n| (n, serde_json::Value::Null))
        .collect();
    check(&files).unwrap();
    for file in required() {
        let value = files.remove(&file).unwrap();
        assert!(check(&files).is_err(), "{file}");
        files.insert(file, value);
    }
    files.insert(
        "splitter/current/models/htdemucs.onnx".into(),
        serde_json::Value::Null,
    );
    assert!(check(&files).is_err());
}
