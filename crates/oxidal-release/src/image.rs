// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Build Oxidal OS image files from a list of packages. See os/images/README.md.
//!
//! Everything runs in a container that sees no drives. The result is a file.
use crate::{
    appliance::command,
    image_lists::{self as lists, Entry},
    image_sources, image_start,
};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const TOOLS: &str = "os/images/Dockerfile";
const PACKAGES_FROM: &str = ".local/artifacts";
pub const OUTPUT: &str = ".local/images";
/// Takes the place of the version in the name of an image without Oxidal.
pub const WITHOUT_OXIDAL: &str = "without-oxidal";

const COMPRESS: &str = r#"set -eu
cd /out
trap 'rm -f "$1.xz.partial"' EXIT
xz -T0 -6 --memlimit-compress=2GiB --stdout "$1" > "$1.xz.partial"
mv "$1.xz.partial" "$1.xz"
sha256sum "$1.xz" > "$1.xz.sha256"
"#;

pub struct System {
    pub name: &'static str,
    /// Debian's name for the processor type.
    pub arch: &'static str,
    suite: &'static str,
    /// Folder in os/images with the partitions and start-up files.
    layout: &'static str,
    boot_folder: &'static str,
    /// Largest size of all packages except Oxidal's own, in MB.
    limit: u64,
    /// Some of the system's own packages need Python.
    has_python: bool,
    /// End of the image's file name. A published one must not name another project.
    pub file_name: &'static str,
}

const SYSTEMS: &[System] = &[
    System {
        name: "pi5",
        arch: "arm64",
        suite: "trixie",
        layout: "pi5",
        boot_folder: "/boot/firmware",
        limit: 450,
        has_python: false,
        file_name: "rpi5-arm64",
    },
    System {
        name: "pc",
        arch: "amd64",
        suite: "trixie",
        layout: "pc",
        boot_folder: "/boot/efi",
        limit: 750,
        has_python: false,
        file_name: "pc-amd64",
    },
    // Built by each user for their own computer. Never publish this image.
    System {
        name: "ubuntu",
        arch: "amd64",
        suite: "resolute",
        layout: "pc",
        boot_folder: "/boot/efi",
        limit: 750,
        // Ubuntu's NetworkManager needs Netplan, which is written in Python.
        has_python: true,
        file_name: "ubuntu-amd64",
    },
];
/// Oxidal's packages, which must all come from the same build.
pub const OWN: &[&str] = &["oxidal", "oxidal-web", "oxidal-appliance"];

struct Package<'a> {
    name: &'a str,
    size: u64,
}

fn system_names() -> Vec<&'static str> {
    SYSTEMS.iter().map(|system| system.name).collect()
}

fn find(name: &str) -> Result<&'static System> {
    SYSTEMS
        .iter()
        .find(|system| system.name == name)
        .ok_or_else(|| {
            let names = system_names().join(", ");
            format!("Unknown system {name}. Use one of: {names}").into()
        })
}

/// The tools container, rebuilt whenever its recipe changes. Packing and
/// starting an image use this computer's own processor type.
pub fn tools(stage: &str, platform: &str) -> Result<String> {
    let version = format!("{:x}", Sha256::digest(fs::read(TOOLS)?));
    let arch = platform.trim_start_matches("linux/");
    let image = format!("oxidal-image-{stage}:{arch}-{}", &version[..12]);
    let found = Command::new("docker")
        .args(["image", "inspect", &image])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()?;
    if !found.success() {
        command(
            Command::new("docker")
                .args(["build", "--platform", platform, "--target", stage])
                .args(["-t", &image, "-"])
                .stdin(File::open(TOOLS)?),
        )?;
    }
    Ok(image)
}

/// `oxidal_1.2.3_arm64.deb` gives the version when the other parts match.
fn version_in<'a>(file: &'a str, package: &str, arch: &str) -> Option<&'a str> {
    let rest = file.strip_prefix(package)?.strip_prefix('_')?;
    let version = rest.strip_suffix(".deb")?;
    version
        .strip_suffix("_all")
        .or_else(|| version.strip_suffix(arch)?.strip_suffix('_'))
}

/// The version for which every Oxidal package exists, and its files.
fn own_packages(files: &[String], arch: &str) -> Result<(String, Vec<String>)> {
    let versions = |package: &str| -> Vec<&str> {
        files
            .iter()
            .filter_map(|file| version_in(file, package, arch))
            .collect()
    };
    let others: Vec<_> = OWN[1..].iter().map(|package| versions(package)).collect();
    let mut complete: Vec<_> = versions(OWN[0])
        .into_iter()
        .filter(|version| others.iter().all(|found| found.contains(version)))
        .collect();
    complete.sort_unstable();
    complete.dedup();
    match complete.as_slice() {
        [version] => {
            let of_version = files.iter().filter(|file| {
                OWN.iter()
                    .any(|package| version_in(file, package, arch) == Some(version))
            });
            Ok(((*version).to_owned(), of_version.cloned().collect()))
        }
        [] => Err(format!(
            "No complete set of {arch} packages ({}) in {PACKAGES_FROM}. \
             Run build-linux and package first.",
            OWN.join(", ")
        )
        .into()),
        _ => Err(format!(
            "Several versions in {PACKAGES_FROM}: {}. Keep one.",
            complete.join(", ")
        )
        .into()),
    }
}

fn check_packages<'a>(system: &System, text: &'a str, entries: &[Entry]) -> Vec<String> {
    let mut problems = Vec::new();
    let mut found: Vec<Package<'a>> = Vec::new();
    for line in text.lines() {
        let fields: Vec<_> = line.split('\t').collect();
        let [state, name, _, _, _, _, size] = fields[..] else {
            problems.push(format!("Unreadable package line: {line}"));
            continue;
        };
        if state != "installed" {
            problems.push(format!("{name} is not fully installed: {state}"));
        }
        let size = size.parse().unwrap_or(0);
        found.push(Package { name, size });
    }
    for name in lists::unlisted(entries, found.iter().map(|package| package.name)) {
        problems.push(format!("Package without a reason: {name}"));
    }
    for entry in entries {
        if !found.iter().any(|package| entry.covers(package.name)) {
            println!("Listed but not installed: {}", entry.name);
        }
    }
    let kilobytes: u64 = found
        .iter()
        .filter(|package| !OWN.contains(&package.name))
        .map(|package| package.size)
        .sum();
    let size = kilobytes.div_ceil(1024);
    println!(
        "{} packages, {size} MB without Oxidal (limit {} MB)",
        found.len(),
        system.limit
    );
    if size > system.limit {
        problems.push(format!("{size} MB is above the {} MB limit", system.limit));
    }
    problems
}

/// Units that start by themselves must be listed, and listed ones must start.
fn check_services(text: &str, entries: &[Entry], own_installed: bool) -> Vec<String> {
    let units: Vec<(&str, &str)> = text
        .lines()
        .filter_map(|line| {
            let mut words = line.split_whitespace();
            Some((words.next()?, words.next()?))
        })
        .collect();
    let starting: Vec<_> = units
        .iter()
        .filter(|(_, state)| state.starts_with("enabled"))
        .map(|(unit, _)| *unit)
        .collect();
    let expected = lists::names(entries, "starts");
    let mut problems = Vec::new();
    for unit in &starting {
        if !expected.contains(unit) {
            problems.push(format!("Service without a reason: {unit}"));
        }
    }
    for unit in expected {
        if own_installed && !starting.contains(&unit) {
            problems.push(format!("Service does not start: {unit}"));
        }
    }
    for unit in lists::names(entries, "blocked") {
        if !units.contains(&(unit, "masked")) && (own_installed || !unit.starts_with("oxidal")) {
            problems.push(format!("Service is not blocked: {unit}"));
        }
    }
    problems
}

fn check(system: &System, work: &Path, own_installed: bool) -> Result<()> {
    let text = |name: &str| fs::read_to_string(work.join(name));
    let names = system_names();
    let packages = lists::read(lists::PACKAGES, system.name, &names)?;
    let services = services(system)?;
    let mut problems = check_packages(system, &text("packages.tsv")?, &packages);
    problems.extend(check_services(
        &text("units.txt")?,
        &services,
        own_installed,
    ));
    for (file, problem) in [
        ("identity.txt", "Secret or identity in the image"),
        ("python.txt", "Python in the image"),
        ("no-licence.txt", "No licence file for"),
    ] {
        if file == "python.txt" && system.has_python {
            continue;
        }
        for line in text(file)?.lines() {
            problems.push(format!("{problem}: {line}"));
        }
    }
    println!("System files use {} MB", text("megabytes")?.trim());
    if problems.is_empty() {
        return Ok(());
    }
    Err(format!("The image is not kept:\n{}", problems.join("\n")).into())
}

/// Services this system may run.
pub fn services(system: &System) -> Result<Vec<Entry>> {
    lists::read(lists::SERVICES, system.name, &system_names())
}

/// Write the lists the container needs before it starts.
fn write_lists(system: &System, work: &Path) -> Result<()> {
    let services = services(system)?;
    let mut preset = File::create(work.join("services.preset"))?;
    writeln!(
        preset,
        "# Made from {} when the image was built.",
        lists::SERVICES
    )?;
    for unit in lists::names(&services, "starts") {
        writeln!(preset, "enable {unit}")?;
    }
    writeln!(preset, "disable *")?;
    let mut blocked = lists::names(&services, "blocked").join("\n");
    blocked.push('\n');
    fs::write(work.join("masked"), blocked)?;
    Ok(())
}

fn build(system: &System, without_oxidal: bool) -> Result<PathBuf> {
    let folder = env::current_dir()?;
    let packages_from = folder.join(PACKAGES_FROM);
    let (version, files) = if without_oxidal {
        (WITHOUT_OXIDAL.to_owned(), Vec::new())
    } else {
        let mut files = Vec::new();
        for entry in fs::read_dir(&packages_from)? {
            files.push(entry?.file_name().to_string_lossy().into_owned());
        }
        own_packages(&files, system.arch)?
    };
    let output = folder.join(OUTPUT);
    let work = output.join(format!("{}.work", system.name));
    if work.exists() {
        fs::remove_dir_all(&work)?;
    }
    fs::create_dir_all(&work)?;
    write_lists(system, &work)?;

    let entries = lists::read(lists::PACKAGES, system.name, &system_names())?;
    let mut chosen = lists::names(&entries, "chosen");
    if without_oxidal {
        chosen.retain(|name| !OWN.contains(name));
    }
    println!("Building Oxidal OS {version} for {}", system.name);
    let platform = format!("linux/{}", system.arch);
    let tools = tools("build", &platform)?;
    let mut docker = Command::new("docker");
    docker
        .args(["run", "--rm", "--platform", &platform])
        .args(["--name", &format!("oxidal-image-build-{}", system.name)])
        // Needed to mount /proc and /sys for the new system. Unlike a
        // privileged container, this one gets none of the computer's drives.
        .args(["--cap-add", "SYS_ADMIN"])
        .args(["--security-opt", "seccomp=unconfined"])
        .args(["--security-opt", "apparmor=unconfined"])
        .arg("-v")
        .arg(format!("{}:/recipe:ro", folder.join("os/images").display()))
        .arg("-v")
        .arg(format!("{}:/out", work.display()))
        .arg("-v")
        .arg(format!("oxidal-image-packages-{}:/cache", system.name));
    for file in &files {
        docker.arg("-v").arg(format!(
            "{0}/{file}:/debs/{file}:ro",
            packages_from.display()
        ));
    }
    for (key, value) in [
        ("RECIPE", system.name),
        ("LAYOUT", system.layout),
        ("ARCH", system.arch),
        ("SUITE", system.suite),
        ("BOOT_FOLDER", system.boot_folder),
        ("CHOSEN", &chosen.join(",")),
        ("VERSION", &version),
    ] {
        docker.arg("-e").arg(format!("{key}={value}"));
    }
    command(docker.args([tools.as_str(), "bash", "/recipe/build.sh"]))?;

    let partial = work.join("image.partial");
    if let Err(error) = check(system, &work, !without_oxidal) {
        fs::remove_file(&partial)?;
        return Err(error);
    }
    let name = format!("oxidal-os-{version}-{}", system.file_name);
    let image = output.join(format!("{name}.img"));
    fs::rename(&partial, &image)?;
    fs::copy(
        work.join("packages.tsv"),
        output.join(format!("{name}.packages.tsv")),
    )?;
    Ok(image)
}

/// The newest image file of a system.
fn newest(system: &System) -> Result<PathBuf> {
    let ending = format!("-{}.img", system.file_name);
    let mut images = Vec::new();
    for entry in fs::read_dir(OUTPUT)? {
        let entry = entry?;
        if entry.file_name().to_string_lossy().ends_with(&ending) {
            images.push((entry.metadata()?.modified()?, entry.path()));
        }
    }
    images.sort();
    let (_, image) = images
        .pop()
        .ok_or_else(|| format!("No image to start. Run image {} first.", system.name))?;
    Ok(image)
}

/// Pack an image for download. Raspberry Pi Imager and other writers open it.
fn compress(system: &System) -> Result<()> {
    let image = newest(system)?;
    let name = image.file_name().and_then(|name| name.to_str());
    let name = name.ok_or("Unreadable image name")?;
    let output = env::current_dir()?.join(OUTPUT);
    let platform = host_platform();
    command(
        Command::new("docker")
            .args(["run", "--rm", "--platform", &platform, "-v"])
            .arg(format!("{}:/out", output.display()))
            .args([tools("build", &platform)?.as_str(), "sh", "-c"])
            .arg(COMPRESS)
            .args(["sh", name]),
    )?;
    println!("Packed {}.xz", output.join(name).display());
    Ok(())
}

pub fn host_platform() -> String {
    let arch = if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        "amd64"
    };
    format!("linux/{arch}")
}

pub fn run(args: &[String]) -> Result<()> {
    let args: Vec<_> = args.iter().map(String::as_str).collect();
    match args[..] {
        ["start", name] => {
            let system = find(name)?;
            image_start::test(system, &newest(system)?)
        }
        ["compress", name] => compress(find(name)?),
        ["sources", name] => {
            let system = find(name)?;
            image_sources::write(system, &newest(system)?)
        }
        [name] | [name, "--without-oxidal"] => {
            let image = build(find(name)?, args.len() == 2)?;
            println!("Built {}", image.display());
            Ok(())
        }
        _ => Err(format!(
            "Usage: rust-script scripts/release.rs image {0} [--without-oxidal] | \
             image start {0} | image compress {0} | image sources {0}",
            system_names().join("|")
        )
        .into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uses_one_complete_set_of_packages() {
        let mut files = vec![
            "oxidal_1.2.3_arm64.deb".to_owned(),
            "oxidal-web_1.2.3_all.deb".to_owned(),
            "oxidal_1.2.3_amd64.deb".to_owned(),
            "manifest.json".to_owned(),
        ];
        assert!(own_packages(&files, "arm64").is_err());
        files.push("oxidal-appliance_1.2.3_arm64.deb".into());
        let (version, found) = own_packages(&files, "arm64").unwrap();
        assert_eq!((version.as_str(), found.len()), ("1.2.3", 3));
        assert!(own_packages(&files, "amd64").is_err());
        for package in OWN {
            files.push(format!("{package}_1.2.4_all.deb"));
        }
        assert!(own_packages(&files, "arm64").is_err());
    }

    #[test]
    fn stops_for_unlisted_or_missing_services() {
        let entry = |section: &str, name: &str| Entry {
            section: section.into(),
            name: name.into(),
        };
        let entries = [entry("starts", "ssh.service"), entry("blocked", "a.timer")];
        let good = "ssh.service enabled disabled\na.timer masked enabled\nb.service static -\n";
        assert!(check_services(good, &entries, true).is_empty());
        let wrong = "ssh.service disabled enabled\na.timer enabled enabled\n";
        assert_eq!(check_services(wrong, &entries, true).len(), 3);
    }

    #[test]
    fn stops_above_the_size_limit() {
        let list = |size: u64| format!("installed\tssh\t1\tall\tssh\t1\t{size}\n");
        let entries = [Entry {
            section: "chosen".into(),
            name: "ssh".into(),
        }];
        let system = &SYSTEMS[0];
        assert!(check_packages(system, &list(1024), &entries).is_empty());
        assert_eq!(check_packages(system, &list(1024 * 451), &entries).len(), 1);
        assert_eq!(check_packages(system, &list(1), &[]).len(), 1);
    }

    #[test]
    fn published_image_names_hold_no_other_project_name() {
        for system in SYSTEMS.iter().filter(|system| system.name != "ubuntu") {
            for name in ["raspberry", "debian", "ubuntu"] {
                assert!(!system.file_name.contains(name));
            }
        }
    }
}
