// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Start an Oxidal OS image in QEMU and check the results: twice, and on the Pi
//! a third time with the storage lock.
//! See os/images/README.md.
//!
//! QEMU has no Pi 5, no radio and no audio interface, so this proves none of
//! them.
use crate::{
    appliance::command,
    image::{self, OUTPUT, System, WITHOUT_OXIDAL},
    image_lists as lists,
};
use std::{collections::BTreeMap, env, fs, path::Path, process::Command};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
type Results = BTreeMap<String, String>;
/// Each start, without hardware help, on a busy computer.
const START_SECONDS: &str = "1500";
/// Parts of the test itself.
const TEST_UNITS: &[&str] = &["oxidal-test.service", "serial-getty@ttyAMA0.service"];

fn parse(text: &str) -> Results {
    text.lines()
        .filter_map(|line| line.split_once('='))
        .map(|(name, value)| (name.to_owned(), value.trim().to_owned()))
        .collect()
}

fn number(results: &Results, name: &str) -> u64 {
    value(results, name).parse().unwrap_or(0)
}

fn value<'a>(results: &'a Results, name: &str) -> &'a str {
    results.get(name).map_or("", String::as_str)
}

fn check_one(
    results: &Results,
    listed: &[lists::Entry],
    with_oxidal: bool,
    pi: bool,
) -> Vec<String> {
    let mut problems = Vec::new();
    let mut expect = |name: &str, good: bool| {
        if !good {
            problems.push(format!("{name}: {}", value(results, name)));
        }
    };
    expect("finished", value(results, "finished") == "yes");
    expect("state", value(results, "state") == "running");
    // Oxidal's first start makes the SSH keys, so SSH cannot run without it.
    let failed = value(results, "failed");
    expect(
        "failed",
        failed.is_empty() || !with_oxidal && failed == "ssh.service",
    );
    if with_oxidal {
        expect("health", value(results, "health").contains("\"version\""));
        expect(
            "without_sign_in",
            value(results, "without_sign_in") == "401",
        );
        expect("with_sign_in", value(results, "with_sign_in") == "200");
        expect("password_list", !value(results, "password_list").is_empty());
    }
    // Everything but the start-up and system partitions belongs to the player.
    let (system, boot) = if pi { (8192, 512) } else { (4096, 256) };
    expect("system_mb", number(results, "system_mb") == system);
    if pi {
        expect("system_free_mb", number(results, "system_free_mb") >= 2048);
        expect("tmp_mb", number(results, "tmp_mb") == 2048);
        if with_oxidal {
            expect("bulk", value(results, "bulk") == "oxidal-admin:700");
        }
    }
    let expected = number(results, "disk_mb").saturating_sub(system + boot);
    expect(
        "data_mb",
        expected > 0 && number(results, "data_mb") > expected * 9 / 10,
    );
    let services = value(results, "running").split_whitespace();
    let started: Vec<_> =
        lists::unlisted(listed, services.filter(|name| !TEST_UNITS.contains(name)));
    if !started.is_empty() {
        problems.push(format!("running without a reason: {}", started.join(", ")));
    }
    problems
}

/// A later start keeps the first one's data and identity.
fn check_both(first: &Results, second: &Results) -> Vec<String> {
    let mut problems = Vec::new();
    for name in ["machine", "ssh_key", "certificate", "saved"] {
        let (before, after) = (value(first, name), value(second, name));
        if before.is_empty() || before != after {
            problems.push(format!("{name} changed from {before} to {after}"));
        }
    }
    if !value(second, "saved").contains("\"audio\"") {
        problems.push("The saved setup step is missing".into());
    }
    problems
}

pub fn test(system: &System, image: &Path) -> Result<()> {
    let folder = env::current_dir()?;
    let output = folder.join(OUTPUT).join(format!("{}.start", system.name));
    if output.exists() {
        fs::remove_dir_all(&output)?;
    }
    fs::create_dir_all(&output)?;
    println!("Starting {}", image.display());
    let platform = image::host_platform();
    let tools = image::tools("start", &platform)?;
    let mut docker = Command::new("docker");
    docker.args(["run", "--rm", "--platform", &platform]);
    docker.args(["--name", &format!("oxidal-image-start-{}", system.name)]);
    let same_processor = platform.ends_with(system.arch);
    if same_processor && Path::new("/dev/kvm").exists() {
        docker.args(["--device", "/dev/kvm"]);
    }
    command(
        docker
            .arg("-v")
            .arg(format!("{}:/image.img:ro", folder.join(image).display()))
            .arg("-v")
            .arg(format!(
                "{}:/start-test:ro",
                folder.join("os/images/start-test").display()
            ))
            .arg("-v")
            .arg(format!("{}:/out", output.display()))
            .arg("-e")
            .arg(format!("SYSTEM={}", system.name))
            .arg("-e")
            .arg(format!("START_SECONDS={START_SECONDS}"))
            .args([tools.as_str(), "bash", "/start-test/run.sh"]),
    )?;
    let listed = image::services(system)?;
    let name = image.to_string_lossy();
    judge(system, &output, &listed, !name.contains(WITHOUT_OXIDAL))
}

fn judge(system: &System, output: &Path, listed: &[lists::Entry], with_oxidal: bool) -> Result<()> {
    let read = |start: u8| fs::read_to_string(output.join(format!("result-{start}.txt")));
    let first = parse(&read(1)?);
    let mut starts = vec![
        ("First", "rw", first.clone()),
        ("Second", "rw", parse(&read(2)?)),
    ];
    if system.name == "pi5" {
        starts.push(("Locked", "ro", parse(&read(3)?)));
    }
    let mut problems = Vec::new();
    for (start, mode, results) in &starts {
        println!("{start} start:");
        for (name, value) in results {
            println!("  {name}: {value}");
        }
        let mut found = check_one(results, listed, with_oxidal, system.name == "pi5");
        if value(results, "system_partition") != *mode {
            found.push(format!("the system partition is not {mode}"));
        }
        if with_oxidal {
            found.extend(check_both(&first, results));
        }
        problems.extend(
            found
                .iter()
                .map(|problem| format!("{start} start, {problem}")),
        );
    }
    if problems.is_empty() {
        println!(
            "All {} starts passed. Hardware is not tested.",
            starts.len()
        );
        return Ok(());
    }
    Err(format!(
        "The image did not pass. Logs are in {}.\n{}",
        output.display(),
        problems.join("\n")
    )
    .into())
}

#[cfg(test)]
mod tests {
    use super::*;
    const GOOD: &str = "finished=yes\nstate=running\nfailed=\nhealth={\"version\":\"1.0.0\"}\n\
        without_sign_in=401\nwith_sign_in=200\npassword_list=/boot/oxidal-passwords.txt\n\
        system_mb=4096\ndisk_mb=16384\ndata_mb=11500\nrunning=a.service oxidal-test.service\nmachine=1\n\
        ssh_key=2\ncertificate=3\nsaved={\"step\":\"audio\"}\n";

    fn listed() -> Vec<lists::Entry> {
        vec![lists::Entry {
            section: "starts".into(),
            name: "a.service".into(),
        }]
    }

    #[test]
    fn accepts_two_good_starts() {
        let good = parse(GOOD);
        assert!(check_one(&good, &listed(), true, false).is_empty());
        assert!(check_both(&good, &good).is_empty());
    }

    #[test]
    fn checks_pi_storage_on_every_start() {
        let mut pi = parse(GOOD);
        for (key, value) in [
            ("system_mb", "8192"),
            ("system_free_mb", "2048"),
            ("tmp_mb", "2048"),
            ("data_mb", "7450"),
            ("bulk", "oxidal-admin:700"),
        ] {
            pi.insert(key.into(), value.into());
        }
        assert!(check_one(&pi, &listed(), true, true).is_empty());
        for (key, value) in [
            ("system_mb", "4096"),
            ("system_free_mb", "2047"),
            ("tmp_mb", "256"),
            ("data_mb", "512"),
            ("bulk", "root:755"),
        ] {
            let mut wrong = pi.clone();
            wrong.insert(key.into(), value.into());
            assert_eq!(check_one(&wrong, &listed(), true, true).len(), 1, "{key}");
        }
    }

    #[test]
    fn finds_what_went_wrong() {
        for (from, to) in [
            ("state=running", "state=degraded"),
            ("failed=", "failed=x.service"),
            ("health={\"version\":\"1.0.0\"}", "health="),
            ("without_sign_in=401", "without_sign_in=200"),
            ("data_mb=11500", "data_mb=512"),
            ("running=a.service", "running=b.service"),
        ] {
            let wrong = parse(&GOOD.replace(from, to));
            assert_eq!(check_one(&wrong, &listed(), true, false).len(), 1, "{to}");
        }
        let no_ssh = parse(&GOOD.replace("failed=", "failed=ssh.service"));
        assert_eq!(check_one(&no_ssh, &listed(), true, false).len(), 1);
        assert!(check_one(&no_ssh, &listed(), false, false).is_empty());
        let other = parse(&GOOD.replace("machine=1", "machine=9"));
        assert_eq!(check_both(&parse(GOOD), &other).len(), 1);
    }
}
