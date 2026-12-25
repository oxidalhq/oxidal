// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Say where the source of every system package in an image is.
//! See docs/oxidal-os.md#source-code.
//!
//! Debian keeps every version of its own packages. Raspberry Pi's changed
//! versions have no such archive, so a release holds a copy of them. Later
//! releases link to that copy until one of those packages changes.
use crate::image::{self, OUTPUT, OWN, System};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    env, fs,
    path::Path,
    process::{Command, Stdio},
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
type Source = (String, String);
const DEBIAN: &str = "https://snapshot.debian.org/package";
const PI: &str = "http://archive.raspberrypi.com/debian/pool/main";
/// Ready-made files from chip makers. Their terms ask for no source.
const FIRMWARE: &str = "firmware-nonfree";

/// Downloads `name=version` sources from Raspberry Pi and packs them. apt
/// checks each file against the signed package list.
const DOWNLOAD: &str = r#"set -eu
name=$1
shift
grep '^deb .*archive.raspberrypi.com' /recipe/pi5/sources.list | sed 's/^deb /deb-src /' \
  > /etc/apt/sources.list.d/pi.list
rm -f /etc/apt/sources.list.d/debian.sources
apt-get update
mkdir /tmp/sources
cd /tmp/sources
apt-get source --download-only --only-source "$@"
test "$(find . -name '*.dsc' | wc -l)" = $#
tar --sort=name --owner=0 --group=0 --mtime=@0 -cf "/out/$name.partial" -- *
mv "/out/$name.partial" "/out/$name"
"#;

/// Name and version of each source package, except Oxidal's own.
fn sources(packages: &str) -> Result<BTreeSet<Source>> {
    let mut found = BTreeSet::new();
    for line in packages.lines() {
        let fields: Vec<_> = line.split('\t').collect();
        let [_, _, _, _, name, version, _] = fields[..] else {
            return Err(format!("Unreadable package line: {line}").into());
        };
        if !OWN.contains(&name) {
            found.insert((name.to_owned(), version.to_owned()));
        }
    }
    Ok(found)
}

/// Raspberry Pi marks its versions with `rpt`, or the package has its name.
fn from_pi((name, version): &Source) -> bool {
    version.contains("+rpt") || name.starts_with("raspi") || name.starts_with("raspberrypi")
}

/// The same packages always give the same file name.
fn copy_name(kept: &[&Source]) -> String {
    let list: String = kept
        .iter()
        .map(|(name, version)| format!("{name}={version}\n"))
        .collect();
    let digest = format!("{:x}", Sha256::digest(list));
    format!("{COPY_START}{}.tar", &digest[..12])
}
const COPY_START: &str = "oxidal-os-rpi5-sources-";

pub fn is_copy(file: &str) -> bool {
    file.strip_prefix(COPY_START)
        .and_then(|rest| rest.strip_suffix(".tar"))
        .is_some_and(|digest| {
            digest.len() == 12 && digest.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
}

fn list(sources: &BTreeSet<Source>, copy: &str) -> String {
    let mut text = "source\tversion\taddress\n".to_owned();
    for source in sources {
        let (name, version) = source;
        let address = match (from_pi(source), name.as_str()) {
            (false, _) => format!("{DEBIAN}/{name}/{version}/"),
            (true, FIRMWARE) => format!("{PI}/f/{name}/"),
            (true, _) => copy.to_owned(),
        };
        text += &format!("{name}\t{version}\t{address}\n");
    }
    text
}

/// Every copy a package list names in its own release must be there.
pub fn check(list: &str, version: &str, has: impl Fn(&str) -> bool) -> Result<()> {
    let own = format!("/releases/download/v{version}/");
    for address in list.lines().filter_map(|line| line.rsplit('\t').next()) {
        if let Some((_, file)) = address.split_once(&own)
            && !has(file)
        {
            return Err(format!("{file} is missing").into());
        }
    }
    Ok(())
}

/// The address of a copy in an earlier release.
fn published(repository: &str, file: &str) -> Result<Option<String>> {
    let output = Command::new("gh")
        .args(["api", "--paginate"])
        .arg(format!("repos/{repository}/releases?per_page=100"))
        .arg("--jq")
        .arg(format!(
            ".[] | select(.draft | not) | .assets[] | select(.name == \"{file}\") | .browser_download_url"
        ))
        .stderr(Stdio::inherit())
        .output()?;
    if !output.status.success() {
        return Err("Could not look for earlier source copies on GitHub".into());
    }
    Ok(String::from_utf8(output.stdout)?
        .lines()
        .next()
        .map(str::to_owned))
}

/// Write the source list of the newest image, and a copy when one is needed.
pub fn write(system: &System, image: &Path) -> Result<()> {
    let name = image.file_name().and_then(|name| name.to_str());
    let name = name
        .and_then(|name| name.strip_suffix(".img"))
        .ok_or("Unreadable image name")?;
    let version = name
        .strip_prefix("oxidal-os-")
        .and_then(|rest| rest.strip_suffix(&format!("-{}", system.file_name)))
        .ok_or("Unreadable image name")?;
    let output = env::current_dir()?.join(OUTPUT);
    let sources = sources(&fs::read_to_string(
        output.join(format!("{name}.packages.tsv")),
    )?)?;
    let kept: Vec<_> = sources
        .iter()
        .filter(|source| from_pi(source) && source.0 != FIRMWARE)
        .collect();
    let mut address = String::new();
    if !kept.is_empty() {
        let file = copy_name(&kept);
        let repository = env::var("GITHUB_REPOSITORY").unwrap_or_else(|_| "oxidalhq/oxidal".into());
        address = match published(&repository, &file)? {
            Some(earlier) => {
                println!("The sources have not changed: {earlier}");
                earlier
            }
            None => {
                download(&output, &file, &kept)?;
                format!("https://github.com/{repository}/releases/download/v{version}/{file}")
            }
        };
    }
    fs::write(
        output.join(format!("{name}.sources.tsv")),
        list(&sources, &address),
    )?;
    println!(
        "Listed {} sources, {} from Raspberry Pi",
        sources.len(),
        kept.len()
    );
    Ok(())
}

fn download(output: &Path, file: &str, kept: &[&Source]) -> Result<()> {
    let platform = image::host_platform();
    crate::appliance::command(
        Command::new("docker")
            .args(["run", "--rm", "--platform", &platform, "-v"])
            .arg(format!(
                "{}:/recipe:ro",
                env::current_dir()?.join("os/images").display()
            ))
            .arg("-v")
            .arg(format!("{}:/out", output.display()))
            .args([image::tools("build", &platform)?.as_str(), "sh", "-c"])
            .args([DOWNLOAD, "sh", file])
            .args(
                kept.iter()
                    .map(|(name, version)| format!("{name}={version}")),
            ),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const PACKAGES: &str = "installed\tsudo\t1.9\tarm64\tsudo\t1.9-3\t10\n\
        installed\tlinux-image\t6\tarm64\tlinux\t1:6.18-1+rpt1\t10\n\
        installed\tlinux-base\t6\tarm64\tlinux\t1:6.18-1+rpt1\t10\n\
        installed\traspi-firmware\t1\tall\traspi-firmware\t1:1.2-1\t10\n\
        installed\tfirmware-brcm80211\t1\tall\tfirmware-nonfree\t1:2-1+rpt4\t10\n\
        installed\toxidal\t1.2.3\tarm64\toxidal\t1.2.3\t10\n";

    #[test]
    fn links_each_source_to_a_lasting_address() {
        let sources = sources(PACKAGES).unwrap();
        assert_eq!(sources.len(), 4);
        let copy = "https://github.com/a/b/releases/download/v1.2.3/copy.tar";
        let text = list(&sources, copy);
        assert!(text.contains("sudo\t1.9-3\thttps://snapshot.debian.org/package/sudo/1.9-3/\n"));
        assert!(text.contains(&format!("linux\t1:6.18-1+rpt1\t{copy}\n")));
        assert!(text.contains(&format!("raspi-firmware\t1:1.2-1\t{copy}\n")));
        assert!(!text.contains(&format!("+rpt4\t{copy}")));
        assert!(check(&text, "1.2.3", |file| file == "copy.tar").is_ok());
        assert!(check(&text, "1.2.3", |_| false).is_err());
        // A later release only links to it.
        assert!(check(&text, "1.2.4", |_| false).is_ok());
    }

    #[test]
    fn names_a_copy_after_its_contents() {
        let one = ("linux".to_owned(), "1".to_owned());
        let two = ("linux".to_owned(), "2".to_owned());
        assert_eq!(copy_name(&[&one]), copy_name(&[&one]));
        assert_ne!(copy_name(&[&one]), copy_name(&[&two]));
        assert!(is_copy(&copy_name(&[&one])));
        assert!(!is_copy("oxidal-os-rpi5-sources-.tar"));
    }
}
