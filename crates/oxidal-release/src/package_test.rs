// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Install, upgrade, restore, remove and purge the packages on every supported
//! Linux system. See os/README.md.
//!
//! Each system runs its own systemd in a disposable container. There is no
//! sound card, so this does not cover audio.
use crate::{package, start::SYSTEMS};
use std::{
    env, fs,
    io::Write,
    path::PathBuf,
    process::{Command, Output, Stdio},
    thread,
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
const COMMON: &str = include_str!("package_test_common.sh");

/// One package's test, which starts from a clean system.
struct Test {
    name: &'static str,
    script: &'static str,
    /// Oxidal OS is built from these systems only.
    systems: &'static [&'static str],
}
const TESTS: &[Test] = &[
    Test {
        name: "oxidal",
        script: include_str!("package_test.sh"),
        systems: SYSTEMS,
    },
    Test {
        name: "oxidal-web",
        script: include_str!("package_test_web.sh"),
        systems: SYSTEMS,
    },
    Test {
        name: "oxidal-appliance",
        script: include_str!("package_test_appliance.sh"),
        systems: &["debian:13", "ubuntu:26.04"],
    },
];

fn docker(args: &[&str]) -> Result<Output> {
    let output = Command::new("docker").args(args).output()?;
    if !output.status.success() {
        return Err(format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }
    Ok(output)
}

/// A small image with systemd, because the plain ones have no service manager.
fn system_image(system: &str, platform: &str) -> Result<String> {
    let name = format!(
        "oxidal-package-test:{}-{}",
        system.replace(':', "-"),
        platform.replace('/', "-")
    );
    let recipe = format!(
        "FROM {system}\nRUN apt-get update && DEBIAN_FRONTEND=noninteractive \
         apt-get install -y --no-install-recommends systemd systemd-sysv dbus curl ca-certificates\n\
         CMD [\"/sbin/init\"]\n"
    );
    let mut build = Command::new("docker")
        .args(["build", "--quiet", "--platform", platform, "-t", &name, "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .spawn()?;
    build
        .stdin
        .take()
        .ok_or("No input for docker build")?
        .write_all(recipe.as_bytes())?;
    if !build.wait()?.success() {
        return Err(format!("Could not prepare {system}").into());
    }
    Ok(name)
}

fn run(
    test: &Test,
    system: &str,
    platform: &str,
    packages: &[PathBuf],
    commit: &str,
) -> Result<()> {
    let image = system_image(system, platform)?;
    let mounts: Vec<_> = packages
        .iter()
        .zip(["oxidal", "oxidal-web", "oxidal-appliance"])
        .map(|(file, name)| format!("--volume={}:/{name}.deb:ro", file.display()))
        .collect();
    let mut start = vec![
        "run",
        "--detach",
        "--rm",
        "--privileged",
        "--platform",
        platform,
        "--tmpfs",
        "/run",
    ];
    start.extend(mounts.iter().map(String::as_str));
    start.push(&image);
    let started = docker(&start)?;
    let container = String::from_utf8(started.stdout)?.trim().to_owned();
    let script = format!("{COMMON}\n{}", test.script);
    let result = docker(&["exec", &container, "bash", "-c", &script, "bash", commit]);
    docker(&["rm", "--force", &container])?;
    result.map(|_| ())
}

/// Test every package on every system, or only the named packages and systems.
pub fn test(only: &[String]) -> Result<()> {
    let tests: Vec<_> = TESTS.iter().map(|test| test.name).collect();
    if let Some(unknown) = only
        .iter()
        .find(|name| !SYSTEMS.contains(&name.as_str()) && !tests.contains(&name.as_str()))
    {
        return Err(format!(
            "Unknown system or package {unknown}. Use one or more of: {}, {}",
            SYSTEMS.join(", "),
            tests.join(", ")
        )
        .into());
    }
    // Naming only a system tests every package on it, and the other way round.
    let chosen = |name: &str, all: &[&str]| {
        !only.iter().any(|item| all.contains(&item.as_str()))
            || only.iter().any(|item| item == name)
    };
    let folder = env::current_dir()?.join(package::OUTPUT);
    let (mut found, mut failed) = (false, false);
    for entry in fs::read_dir(&folder)? {
        let bundle = entry?.path();
        let Ok(manifest) = fs::read(bundle.join("manifest.json")) else {
            continue;
        };
        found = true;
        let manifest = serde_json::from_slice(&manifest)?;
        let packages: Vec<_> = package::file_names(&manifest)
            .map_err(|error| error.to_string())?
            .iter()
            .map(|name| folder.join(name))
            .collect();
        let commit = manifest["source_revision"].as_str().ok_or("No commit")?;
        let arch = package::architecture(&manifest).map_err(|error| error.to_string())?;
        let platform = format!("linux/{arch}");
        thread::scope(|scope| {
            let runs: Vec<_> = SYSTEMS
                .iter()
                .filter(|system| chosen(system, SYSTEMS))
                .map(|system| {
                    let (packages, platform, tests) = (&packages, &platform, &tests);
                    let run_tests = move || {
                        let mut passed = true;
                        for test in TESTS {
                            if !chosen(test.name, tests) || !test.systems.contains(system) {
                                continue;
                            }
                            match run(test, system, platform, packages, commit) {
                                Ok(()) => println!("{} {arch} on {system}: passed", test.name),
                                Err(error) => {
                                    passed = false;
                                    eprintln!("{} {arch} on {system}: {error}", test.name);
                                }
                            }
                        }
                        passed
                    };
                    scope.spawn(run_tests)
                })
                .collect();
            for run in runs {
                failed |= !run.join().expect("The package test stopped");
            }
        });
    }
    if !found {
        return Err("No package to test. Run build-linux and package first.".into());
    }
    if failed {
        return Err("A package did not pass on every system it was tested on".into());
    }
    Ok(())
}
