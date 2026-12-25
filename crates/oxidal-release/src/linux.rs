// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Build complete Linux bundles in one Debian 12 image. See os/README.md.
//!
//! The source is copied into a Docker volume, so the checkout stays unchanged.
//! Compiled files and downloaded sources stay in that volume between builds.
use crate::{appliance::command, bundle::Identity};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    path::Path,
    process::{Command, Stdio},
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const RECIPE: &str = "os/build/Dockerfile";
const OUTPUT: &str = ".local/artifacts";
const BUILD: &str = r#"set -eu
mkdir -p /work/src
find /work/src -mindepth 1 -maxdepth 1 ! -name .local -exec rm -rf {} +
tar -xf - -C /work/src
cd /work/src
export npm_config_store_dir=/work/pnpm
pnpm install --frozen-lockfile
cargo run --locked --quiet -p oxidal-release -- bundle "$@"
chown -R "$OUTPUT_OWNER" /out
"#;

fn docker_arch(target: &str) -> Result<&'static str> {
    match target {
        "arm64" => Ok("arm64"),
        "x64" => Ok("amd64"),
        _ => Err(format!("Unknown processor type {target}. Use arm64 or x64.").into()),
    }
}

/// The build image, rebuilt whenever its recipe changes.
pub fn image(arch: &str) -> Result<String> {
    let version = format!("{:x}", Sha256::digest(fs::read(RECIPE)?));
    let image = format!("oxidal-linux-build:{arch}-{}", &version[..12]);
    let found = Command::new("docker")
        .args(["image", "inspect", &image])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()?;
    if !found.success() {
        command(
            Command::new("docker")
                .args(["build", "--platform", &format!("linux/{arch}")])
                .args(["-t", &image, "-"])
                .stdin(File::open(RECIPE)?),
        )?;
    }
    Ok(image)
}

/// Pack every tracked and new file, but nothing that Git ignores.
fn pack_source(archive: &Path) -> Result<()> {
    let listed = Command::new("git")
        .args([
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "-z",
        ])
        .output()?;
    if !listed.status.success() {
        return Err("Could not list the source files".into());
    }
    let names = String::from_utf8(listed.stdout)?;
    let present: Vec<_> = names
        .split('\0')
        .filter(|name| !name.is_empty() && Path::new(name).symlink_metadata().is_ok())
        .collect();
    let list = archive.with_extension("list");
    fs::write(&list, present.join("\0"))?;
    let mut tar = Command::new("tar");
    if cfg!(target_os = "macos") {
        tar.args(["--no-mac-metadata", "--no-xattrs"]);
    }
    command(
        tar.env("COPYFILE_DISABLE", "1")
            .args(["--null", "-cf"])
            .arg(archive)
            .arg("-T")
            .arg(&list),
    )
}

fn id(flag: &str) -> Result<String> {
    let output = Command::new("id").arg(flag).output()?;
    Ok(String::from_utf8(output.stdout)?.trim().to_owned())
}

pub fn build(args: &[String]) -> Result<()> {
    let (flags, mut targets): (Vec<&str>, Vec<&str>) = args
        .iter()
        .map(String::as_str)
        .partition(|arg| arg.starts_with('-'));
    if flags.iter().any(|flag| *flag != "--allow-modified") {
        return Err("Unknown option. Use --allow-modified for a test build.".into());
    }
    if targets.is_empty() {
        targets.push(if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x64"
        });
    }
    let arches: Vec<_> = targets
        .iter()
        .map(|target| docker_arch(target))
        .collect::<Result<_>>()?;
    let identity = Identity::read()?;
    identity.require_clean(!flags.is_empty())?;
    fs::create_dir_all(OUTPUT)?;
    let source = Path::new(".local/linux-source.tar");
    pack_source(source)?;
    let output = env::current_dir()?.join(OUTPUT);
    let owner = format!("OUTPUT_OWNER={}:{}", id("-u")?, id("-g")?);
    for (target, arch) in targets.iter().zip(arches) {
        let image = image(arch)?;
        println!("Building the {target} bundle");
        let mut docker = Command::new("docker");
        docker
            .args(["run", "--rm", "-i", "--platform"])
            .arg(format!("linux/{arch}"))
            .arg("-v")
            .arg(format!("oxidal-linux-build-{arch}:/work"))
            .arg("-v")
            .arg(format!("{}:/out", output.display()));
        for (key, value) in identity.variables() {
            docker.arg("-e").arg(format!("{key}={value}"));
        }
        for setting in [
            owner.as_str(),
            "CI=true",
            "CARGO_TARGET_DIR=/work/target",
            "OXIDAL_ARTIFACT_DIR=/out",
            // The image already has this compiler. Otherwise rustup would
            // download the workspace's editor and lint tools as well.
            "RUSTUP_TOOLCHAIN=1.95.0",
        ] {
            docker.args(["-e", setting]);
        }
        command(
            docker
                .args([image.as_str(), "sh", "-c", BUILD, "sh"])
                .args(&flags)
                .stdin(File::open(source)?),
        )?;
    }
    Ok(())
}

#[test]
fn names_docker_processor_types() {
    assert_eq!(docker_arch("x64").unwrap(), "amd64");
    assert_eq!(docker_arch("arm64").unwrap(), "arm64");
    assert!(docker_arch("armv7").is_err());
}
