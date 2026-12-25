// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Pack finished Linux bundles as Debian packages. See os/README.md.
//!
//! The package holds the same files as the bundle, so nothing is compiled here.
use crate::{appliance::command, linux};
use serde_json::Value;
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub const OUTPUT: &str = ".local/artifacts";
/// Libraries the programs load. `test-packages` fails when one is missing.
pub const NEEDS: &str = "bash, ca-certificates, libasound2t64 | libasound2, libc6 (>= 2.36), \
     libfontconfig1, libfreetype6, libgcc-s1, liblilv-0-0, libnss-systemd, libstdc++6, systemd";
/// Source, destination and mode.
type File = (&'static str, &'static str, u32);

struct Package {
    name: &'static str,
    /// Holds no compiled programs, so one file serves both processor types.
    any_processor: bool,
    /// `=V` stands for this package's own version.
    needs: &'static str,
    recommends: &'static str,
    description: &'static str,
    /// Folder with the scripts that run during install and removal.
    scripts: &'static str,
    /// Every bundle file except the ones only an Oxidal OS image uses.
    whole_bundle: bool,
    /// Files from the finished bundle.
    bundle_files: &'static [File],
    /// Files from this repository.
    files: &'static [File],
    /// Link target and link.
    links: &'static [(&'static str, &'static str)],
}

const PACKAGES: &[Package] = &[
    Package {
        name: "oxidal",
        any_processor: false,
        needs: NEEDS,
        recommends: "xdg-utils",
        description: "Guitar and bass rigs in the browser
 Oxidal plays Neural Amp Modeler captures and LV2 effects through a USB audio
 interface, with scenes, set lists and MIDI foot control. It listens on this
 computer only and keeps its library in /var/lib/oxidal.",
        scripts: "os/debian",
        whole_bundle: true,
        bundle_files: &[],
        files: SYSTEM_FILES,
        links: &[],
    },
    Package {
        name: "oxidal-web",
        any_processor: true,
        needs: "nginx, openssl, oxidal, systemd",
        recommends: "avahi-daemon",
        description: "Open Oxidal from phones and other computers
 Adds an HTTPS address with sign-in for Oxidal, on port 8443. The certificate
 and password are made on this computer. Existing websites are not changed.",
        scripts: "os/debian/web",
        whole_bundle: false,
        bundle_files: &[],
        files: WEB_FILES,
        links: &[],
    },
    Package {
        name: "oxidal-appliance",
        any_processor: false,
        needs: "avahi-daemon, dnsmasq-base, iw, libc6 (>= 2.36), libgcc-s1, libnss-systemd, network-manager, \
             openssl, oxidal (=V), oxidal-web (=V), passwd, rfkill, sudo, systemd, \
             tzdata",
        recommends: "openssh-server, plymouth",
        description: "Device settings for Oxidal OS
 Turns a system into an Oxidal device: Wi-Fi hotspot, network control, storage
 lock, full processor speed, start-up picture and browser terminal. It installs
 on Oxidal OS only.",
        scripts: "os/debian/appliance",
        whole_bundle: false,
        bundle_files: &[
            (
                "bin/oxidal-debug-service",
                "opt/oxidal/bin/oxidal-debug-service",
                0o755,
            ),
            (
                "bin/oxidal-terminal-service",
                "opt/oxidal/bin/oxidal-terminal-service",
                0o755,
            ),
            (
                "ui/brand/boot-splash.png",
                "usr/share/plymouth/themes/oxidal/boot-splash.png",
                0o644,
            ),
        ],
        files: APPLIANCE_FILES,
        // The hotspot page offers the certificate that oxidal-web makes.
        links: &[("/var/lib/oxidal-web/public", "usr/share/oxidal/public")],
    },
];
/// Files placed outside /opt/oxidal.
const SYSTEM_FILES: &[File] = &[
    (
        "os/config/oxidald.service",
        "usr/lib/systemd/system/oxidald.service",
        0o644,
    ),
    (
        "os/config/oxidal-packs.service",
        "usr/lib/systemd/system/oxidal-packs.service",
        0o644,
    ),
    (
        "os/debian/oxidal.sysusers",
        "usr/lib/sysusers.d/oxidal.conf",
        0o644,
    ),
    (
        "os/debian/oxidal.desktop",
        "usr/share/applications/oxidal.desktop",
        0o644,
    ),
    (
        "apps/web/public/brand/mark.svg",
        "usr/share/icons/hicolor/scalable/apps/oxidal.svg",
        0o644,
    ),
    ("NOTICE", "usr/share/doc/oxidal/copyright", 0o644),
    ("os/debian/oxidal", "usr/bin/oxidal", 0o755),
];
const SCRIPTS: &[&str] = &["preinst", "postinst", "prerm", "postrm"];

const WEB_FILES: &[File] = &[
    ("os/debian/web/oxidal-web", "usr/sbin/oxidal-web", 0o755),
    (
        "os/debian/web/site.conf",
        "usr/share/oxidal-web/site.conf",
        0o644,
    ),
    (
        "os/debian/web/nginx.conf",
        "etc/nginx/conf.d/oxidal.conf",
        0o644,
    ),
    ("os/debian/web/web.conf", "etc/oxidal/web.conf", 0o644),
    (
        "os/debian/web/oxidal-web.service",
        "usr/lib/systemd/system/oxidal-web.service",
        0o644,
    ),
    (
        "os/debian/web/oxidal-web.timer",
        "usr/lib/systemd/system/oxidal-web.timer",
        0o644,
    ),
    ("NOTICE", "usr/share/doc/oxidal-web/copyright", 0o644),
];
const APPLIANCE_FILES: &[File] = &[
    (
        "os/config/oxidal-device.service",
        "usr/lib/systemd/system/oxidal-device.service",
        0o644,
    ),
    (
        "os/config/oxidal-debug.service",
        "usr/lib/systemd/system/oxidal-debug.service",
        0o644,
    ),
    (
        "os/config/oxidal-terminal.service",
        "usr/lib/systemd/system/oxidal-terminal.service",
        0o644,
    ),
    (
        "os/config/oxidal-admin-terminal.service",
        "usr/lib/systemd/system/oxidal-admin-terminal.service",
        0o644,
    ),
    (
        "os/debian/appliance/oxidal-first-start.service",
        "usr/lib/systemd/system/oxidal-first-start.service",
        0o644,
    ),
    (
        "os/debian/appliance/oxidal-regdomain.service",
        "usr/lib/systemd/system/oxidal-regdomain.service",
        0o644,
    ),
    (
        "os/debian/appliance/oxidal-first-start",
        "usr/lib/oxidal-appliance/oxidal-first-start",
        0o755,
    ),
    (
        "os/config/oxidald-appliance.conf",
        "usr/lib/systemd/system/oxidald.service.d/appliance.conf",
        0o644,
    ),
    (
        "os/debian/appliance/storage-lock.conf",
        "usr/lib/systemd/system/systemd-remount-fs.service.d/oxidal-storage.conf",
        0o644,
    ),
    (
        "os/config/oxidal-journal.conf",
        "usr/lib/systemd/journald.conf.d/oxidal-appliance.conf",
        0o644,
    ),
    (
        "os/debian/appliance/oxidal-appliance.sysusers",
        "usr/lib/sysusers.d/oxidal-appliance.conf",
        0o644,
    ),
    (
        "os/debian/appliance/oxidal-appliance.tmpfiles",
        "usr/lib/tmpfiles.d/oxidal-appliance.conf",
        0o644,
    ),
    (
        "os/debian/appliance/wireless",
        "etc/default/oxidal-wireless",
        0o644,
    ),
    (
        "os/debian/appliance/web.conf",
        "usr/lib/oxidal-web/appliance.conf",
        0o644,
    ),
    (
        "os/config/oxidal-portal.conf",
        "etc/nginx/conf.d/oxidal-portal.conf",
        0o644,
    ),
    (
        "os/config/oxidal-portal-dns.conf",
        "etc/NetworkManager/dnsmasq-shared.d/oxidal-portal.conf",
        0o644,
    ),
    (
        "os/config/oxidal-welcome.html",
        "usr/share/oxidal/portal/index.html",
        0o644,
    ),
    (
        "os/config/branding/banner.txt",
        "etc/issue.d/90-oxidal.issue",
        0o644,
    ),
    (
        "os/config/branding/banner.txt",
        "etc/motd.d/90-oxidal",
        0o644,
    ),
    (
        "os/config/branding/oxidal.plymouth",
        "usr/share/plymouth/themes/oxidal/oxidal.plymouth",
        0o644,
    ),
    (
        "os/config/branding/oxidal.script",
        "usr/share/plymouth/themes/oxidal/oxidal.script",
        0o644,
    ),
    ("NOTICE", "usr/share/doc/oxidal-appliance/copyright", 0o644),
];

/// Parts only an Oxidal OS image uses.
fn image_only(name: &str) -> bool {
    name.starts_with("os/")
        || [
            "bin/oxidal-debug-service",
            "bin/oxidal-terminal-service",
            "bin/oxidal-preset-seed",
        ]
        .contains(&name)
}

fn is_program(name: &str) -> bool {
    name.starts_with("bin/") || name.starts_with("splitter/current/bin/")
}

fn git(args: &[&str]) -> Result<String> {
    let output = Command::new("git").args(args).output()?;
    if !output.status.success() {
        return Err("Could not read the package's source commit".into());
    }
    Ok(String::from_utf8(output.stdout)?.trim().to_owned())
}

/// A test build sorts after its release and after older test builds, so apt
/// treats it as an upgrade. Only an unchanged, tagged commit is a release.
fn version_for(manifest: &Value, tags: &str, committed: &str) -> Result<String> {
    let version = manifest["versions"]["."].as_str().ok_or("No version")?;
    let tag = format!("v{version}");
    if manifest["working_tree"] == "clean" && tags.lines().any(|name| name == tag) {
        return Ok(version.into());
    }
    let commit = manifest["source_revision"].as_str().ok_or("No commit")?;
    let commit = commit.get(..8).unwrap_or(commit);
    Ok(format!("{version}+dev{committed}.{commit}"))
}

fn version(manifest: &Value) -> Result<String> {
    let commit = manifest["source_revision"].as_str().ok_or("No commit")?;
    version_for(
        manifest,
        &git(&["tag", "--points-at", commit])?,
        &git(&[
            "show",
            "--no-patch",
            "--format=%cd",
            "--date=format:%Y%m%d%H%M",
            commit,
        ])?,
    )
}

pub fn architecture(manifest: &Value) -> Result<&'static str> {
    match manifest["target"].as_str() {
        Some("linux-arm64") => Ok("arm64"),
        Some("linux-x64") => Ok("amd64"),
        _ => Err("Unknown bundle processor type".into()),
    }
}

/// Names for one bundle: `oxidal`, `oxidal-web` and `oxidal-appliance`, in that
/// order, which is also the order they depend on each other.
pub fn file_names(manifest: &Value) -> Result<Vec<String>> {
    let (version, arch) = (version(manifest)?, architecture(manifest)?);
    Ok(PACKAGES
        .iter()
        .map(|package| package.file_name(&version, arch))
        .collect())
}

impl Package {
    fn processor(&self, arch: &'static str) -> &'static str {
        if self.any_processor { "all" } else { arch }
    }

    fn file_name(&self, version: &str, arch: &'static str) -> String {
        format!("{}_{version}_{}.deb", self.name, self.processor(arch))
    }

    fn control(&self, version: &str, arch: &'static str, size: u64) -> String {
        format!(
            "Package: {}\nVersion: {version}\nArchitecture: {}\n\
             Maintainer: Oxidal <https://github.com/oxidalhq/oxidal>\n\
             Installed-Size: {size}\nDepends: {}\nRecommends: {}\n\
             Section: sound\nPriority: optional\n\
             Homepage: https://github.com/oxidalhq/oxidal\nDescription: {}\n",
            self.name,
            self.processor(arch),
            self.needs.replace("=V", &format!("= {version}")),
            self.recommends,
            self.description,
        )
    }

    /// Settings a person may edit. An upgrade keeps their changes.
    fn settings(&self) -> String {
        self.files
            .iter()
            .filter(|(_, to, _)| to.starts_with("etc/"))
            .map(|(_, to, _)| format!("/{to}\n"))
            .collect()
    }
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: u32) -> Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(mode))?;
    Ok(())
}
#[cfg(not(unix))]
fn set_mode(_: &Path, _: u32) -> Result<()> {
    Err("Packages are built on Linux or macOS".into())
}

/// Copy one file and return its size, rounded up to whole KiB.
fn place(from: &Path, to: &Path, mode: u32) -> Result<u64> {
    let folder = to.parent().ok_or("Invalid destination")?;
    fs::create_dir_all(folder)?;
    let size = fs::copy(from, to).map_err(|error| format!("{}: {error}", from.display()))?;
    set_mode(to, mode)?;
    Ok(size.div_ceil(1024))
}

fn open_folders(folder: &Path) -> Result<()> {
    set_mode(folder, 0o755)?;
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            open_folders(&entry.path())?;
        }
    }
    Ok(())
}

#[cfg(unix)]
fn link(target: &str, path: &Path) -> Result<()> {
    fs::create_dir_all(path.parent().ok_or("Invalid destination")?)?;
    Ok(std::os::unix::fs::symlink(target, path)?)
}
#[cfg(not(unix))]
fn link(_: &str, _: &Path) -> Result<()> {
    Err("Packages are built on Linux or macOS".into())
}

/// Lay out one package's files and return their size in KiB.
fn fill(package: &Package, bundle: &Path, manifest: &Value, tree: &Path) -> Result<u64> {
    let mut size = 0;
    if package.whole_bundle {
        let files = manifest["files"].as_object().ok_or("No file list")?;
        for name in files.keys().map(String::as_str).chain(["manifest.json"]) {
            if image_only(name) {
                continue;
            }
            let mode = if is_program(name) { 0o755 } else { 0o644 };
            size += place(
                &bundle.join(name),
                &tree.join("opt/oxidal").join(name),
                mode,
            )?;
        }
    }
    for (from, to, mode) in package.bundle_files {
        size += place(&bundle.join(from), &tree.join(to), *mode)?;
    }
    for (from, to, mode) in package.files {
        size += place(Path::new(from), &tree.join(to), *mode)?;
    }
    for (target, path) in package.links {
        link(target, &tree.join(path))?;
    }
    for script in SCRIPTS {
        place(
            &Path::new(package.scripts).join(script),
            &tree.join("DEBIAN").join(script),
            0o755,
        )?;
    }
    Ok(size)
}

fn write_text(path: &Path, text: &str) -> Result<()> {
    fs::write(path, text)?;
    set_mode(path, 0o644)
}

/// `made` is the commit's time in seconds, so the same commit gives the same file.
fn make(tree: &Path, output: &Path, name: &str, made: &str) -> Result<()> {
    // Ubuntu's own default compression is newer than some tools can read.
    let build = ["dpkg-deb", "--root-owner-group", "-Zxz", "--build"];
    let made = format!("SOURCE_DATE_EPOCH={made}");
    if cfg!(target_os = "linux") {
        command(
            Command::new("env")
                .arg(made)
                .args(build)
                .arg(tree)
                .arg(output.join(name)),
        )
    } else {
        // Only packing happens here, so this computer's own type is fastest.
        let host = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "amd64"
        };
        command(
            Command::new("docker")
                .args(["run", "--rm", "--platform", &format!("linux/{host}"), "-e"])
                .arg(made)
                .arg("-v")
                .arg(format!("{}:/tree:ro", tree.display()))
                .arg("-v")
                .arg(format!("{}:/out", output.display()))
                .arg(linux::image(host)?)
                .args(build)
                .args(["/tree", &format!("/out/{name}")]),
        )
    }
}

fn pack(bundle: &Path) -> Result<Vec<PathBuf>> {
    super::verify(bundle, None)?;
    let manifest: Value = serde_json::from_slice(&fs::read(bundle.join("manifest.json"))?)?;
    let (version, arch) = (version(&manifest)?, architecture(&manifest)?);
    let commit = manifest["source_revision"].as_str().ok_or("No commit")?;
    let made = git(&["show", "--no-patch", "--format=%ct", commit])?;
    let output = env::current_dir()?.join(OUTPUT);
    let mut packed = Vec::new();
    for package in PACKAGES {
        let tree = env::current_dir()?
            .join(".local/package")
            .join(arch)
            .join(package.name);
        if tree.exists() {
            fs::remove_dir_all(&tree)?;
        }
        let size = fill(package, bundle, &manifest, &tree)?;
        write_text(
            &tree.join("DEBIAN/control"),
            &package.control(&version, arch, size),
        )?;
        let settings = package.settings();
        if !settings.is_empty() {
            write_text(&tree.join("DEBIAN/conffiles"), &settings)?;
        }
        open_folders(&tree)?;
        let name = package.file_name(&version, arch);
        make(&tree, &output, &name, &made)?;
        fs::remove_dir_all(&tree)?;
        packed.push(output.join(name));
    }
    Ok(packed)
}

pub fn build() -> Result<()> {
    let mut found = false;
    for entry in fs::read_dir(OUTPUT)? {
        let bundle = entry?.path();
        if bundle.join("manifest.json").is_file() {
            found = true;
            for package in pack(&bundle)? {
                println!("Packed {}", package.display());
            }
        }
    }
    if !found {
        return Err("No bundle to pack. Run build-linux first.".into());
    }
    Ok(())
}

#[test]
fn only_a_tagged_unchanged_commit_is_a_release() {
    let mut manifest = serde_json::json!({
        "versions": {".": "1.2.3"}, "working_tree": "clean",
        "source_revision": "0123456789abcdef", "target": "linux-x64"
    });
    let name = |manifest: &Value, tags| version_for(manifest, tags, "202612230130").unwrap();
    assert_eq!(architecture(&manifest).unwrap(), "amd64");
    assert_eq!(name(&manifest, "v1.2.3"), "1.2.3");
    let test_build = "1.2.3+dev202612230130.01234567";
    assert_eq!(name(&manifest, ""), test_build);
    assert_eq!(name(&manifest, "v1.2.2"), test_build);
    manifest["working_tree"] = "dirty".into();
    assert_eq!(name(&manifest, "v1.2.3"), test_build);
}
#[test]
fn leaves_image_parts_out() {
    assert!(image_only("os/provision.py"));
    assert!(image_only("bin/oxidal-terminal-service"));
    assert!(!image_only("bin/oxidal-device-service"));
    assert!(is_program("splitter/current/bin/demucs-onnx.real"));
    assert!(!is_program("lib/liboxidal_tone3000.so"));
}
#[test]
fn control_lists_the_needed_libraries() {
    let text = PACKAGES[0].control("1.0.0", "arm64", 12);
    assert!(text.contains("\nDepends: bash, ca-certificates, libasound2t64 | libasound2,"));
    assert!(text.contains("\nInstalled-Size: 12\n"));
    // Continuation lines of the description start with a space.
    let description = text.split("Description: ").nth(1).unwrap();
    assert!(
        description
            .lines()
            .skip(1)
            .all(|line| line.starts_with(' '))
    );
}
#[test]
fn packages_name_their_processor_and_version() {
    let names: Vec<_> = PACKAGES
        .iter()
        .map(|package| package.file_name("1.0.0", "amd64"))
        .collect();
    assert_eq!(
        names,
        [
            "oxidal_1.0.0_amd64.deb",
            "oxidal-web_1.0.0_all.deb",
            "oxidal-appliance_1.0.0_amd64.deb"
        ]
    );
    let text = PACKAGES[2].control("1.0.0", "amd64", 12);
    assert!(text.contains(" oxidal (= 1.0.0), oxidal-web (= 1.0.0),"));
}
#[test]
fn every_file_has_one_package_and_settings_are_kept() {
    let mut seen = std::collections::BTreeSet::new();
    for package in PACKAGES {
        for (_, to, _) in package.bundle_files.iter().chain(package.files) {
            assert!(seen.insert(*to), "{to} is in two packages");
        }
    }
    // Device settings and the terminal must never reach an ordinary computer.
    for (from, to, _) in SYSTEM_FILES.iter().chain(WEB_FILES) {
        assert!(!from.contains("appliance") && !to.contains("NetworkManager"));
    }
    assert_eq!(
        PACKAGES[1].settings(),
        "/etc/nginx/conf.d/oxidal.conf\n/etc/oxidal/web.conf\n"
    );
    assert_eq!(PACKAGES[0].settings(), "");
}
