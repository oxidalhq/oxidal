// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Publish a tested release on GitHub in two steps. See docs/development.md.
//!
//! `draft` pushes the tag and uploads the files to a draft. `finish` downloads
//! them again, compares them and makes the release public. Either step can be
//! repeated after a failure. A published release is never changed.
use crate::{
    candidate::{git, report},
    publish_files::{self, Sums},
    versions,
};
use serde_json::Value;
use std::{env, fs, path::Path, process::Command};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
/// Repository variable that allows publishing. Anything but `on` pauses it.
pub const SWITCH: &str = "OXIDAL_RELEASES";

#[derive(Debug, PartialEq, Eq)]
enum State {
    Missing,
    Draft { files: Vec<String> },
    Published,
}

struct Release {
    version: String,
    tag: String,
    commit: String,
    source: String,
    repository: String,
}

impl Release {
    /// The release prepared in this checkout.
    fn read() -> Result<Self> {
        let version = versions::current()?;
        let tag = format!("v{version}");
        let here = Path::new(".");
        let commit = git(here, &["rev-parse", "HEAD"])?;
        if git(here, &["rev-parse", &format!("refs/tags/{tag}^{{commit}}")])? != commit {
            return Err(format!("Check out {tag} first").into());
        }
        let repository = env::var("GITHUB_REPOSITORY")
            .map_err(|_| "Set GITHUB_REPOSITORY to the owner and name of the repository")?;
        Ok(Self {
            version,
            source: git(here, &["rev-parse", "HEAD^"])?,
            tag,
            commit,
            repository,
        })
    }

    /// The commit a name points to on GitHub.
    fn remote(&self, name: &str) -> Result<Option<String>> {
        // An annotated tag is listed twice. The second line names its commit.
        let peeled = format!("{name}^{{}}");
        let listed = git(Path::new("."), &["ls-remote", "origin", name, &peeled])?;
        let find = |wanted: &str| {
            listed
                .lines()
                .filter_map(|line| line.split_once('\t'))
                .find(|(_, found)| *found == wanted)
                .map(|(commit, _)| commit.to_owned())
        };
        Ok(find(&peeled).or_else(|| find(name)))
    }

    /// Whether the tag is on GitHub. It must be this release's own tag.
    fn tag_pushed(&self) -> Result<bool> {
        match self.remote(&format!("refs/tags/{}", self.tag))? {
            None => Ok(false),
            Some(commit) if commit == self.commit => Ok(true),
            Some(commit) => Err(format!(
                "{} is already used by {commit}. Run all jobs again to choose a new version.",
                self.tag
            )
            .into()),
        }
    }

    fn gh(&self, action: &str) -> Command {
        let mut command = Command::new("gh");
        command
            .args(["release", action, &self.tag])
            .args(["--repo", &self.repository]);
        command
    }

    fn state(&self) -> Result<State> {
        let output = self
            .gh("view")
            .args(["--json", "isDraft,assets"])
            .output()?;
        if !output.status.success() {
            let error = String::from_utf8_lossy(&output.stderr);
            // Any other failure must not look like a missing release.
            if error.contains("release not found") {
                return Ok(State::Missing);
            }
            return Err(format!("Could not read {}: {}", self.tag, error.trim()).into());
        }
        let release: Value = serde_json::from_slice(&output.stdout)?;
        match release["isDraft"].as_bool() {
            Some(false) => Ok(State::Published),
            Some(true) => Ok(State::Draft {
                files: release["assets"]
                    .as_array()
                    .ok_or("No file list")?
                    .iter()
                    .filter_map(|file| file["name"].as_str().map(str::to_owned))
                    .collect(),
            }),
            None => Err("GitHub did not report the release state".into()),
        }
    }
}

fn run(command: &mut Command) -> Result<()> {
    if !command.status()?.success() {
        return Err(format!("Failed: {command:?}").into());
    }
    Ok(())
}

/// GitHub Actions may publish only for a push to main, and only when the owner
/// has turned releases on.
fn allowed(read: impl Fn(&str) -> Option<String>) -> std::result::Result<(), String> {
    if read(SWITCH).as_deref() != Some("on") {
        return Err(format!("releases are paused. {SWITCH} is not `on`."));
    }
    if read("GITHUB_ACTIONS").is_some()
        && (read("GITHUB_EVENT_NAME").as_deref() != Some("push")
            || read("GITHUB_REF").as_deref() != Some("refs/heads/main"))
    {
        return Err("this run is not a push to main.".into());
    }
    Ok(())
}

fn stop(why: &str) -> Result<()> {
    report(&[("state", "stopped")], &format!("Not published: {why}"))
}

/// Push the tag, then upload the files to a draft release.
pub fn draft(folder: &Path) -> Result<()> {
    if let Err(why) = allowed(|name| env::var(name).ok()) {
        return stop(&why);
    }
    let release = Release::read()?;
    let tag = &release.tag;
    let sums = publish_files::read(folder, &release.version)?;
    let notes = versions::entry(&fs::read_to_string("CHANGELOG.md")?, &release.version)?;

    let pushed = release.tag_pushed()?;
    let state = release.state()?;
    if state == State::Published {
        if !pushed {
            return Err(format!("{tag} is published, but its tag is missing").into());
        }
        return report(
            &[("state", "published")],
            &format!("{tag} is already published. Nothing was changed."),
        );
    }
    if !pushed {
        // Once the tag is public its release is finished, even if main moved.
        if release.remote("refs/heads/main")?.as_deref() != Some(release.source.as_str()) {
            return stop("main has a newer commit, which has its own run.");
        }
        let reference = format!("refs/tags/{tag}");
        run(Command::new("git").args(["push", "origin", &format!("{reference}:{reference}")]))?;
    }

    let notes_file = env::temp_dir().join(format!("oxidal-notes-{}.md", std::process::id()));
    fs::write(&notes_file, notes)?;
    let title = format!("Oxidal {}", release.version);
    let describe = |command: &mut Command| {
        run(command
            .args(["--draft", "--verify-tag", "--title", &title, "--notes-file"])
            .arg(&notes_file))
    };
    let described = match &state {
        State::Missing => describe(&mut release.gh("create")),
        _ => describe(&mut release.gh("edit")),
    };
    fs::remove_file(&notes_file)?;
    described?;
    if let State::Draft { files } = &state {
        for old in files.iter().filter(|file| !sums.contains_key(*file)) {
            run(release.gh("delete-asset").args([old, "--yes"]))?;
        }
    }
    run(release
        .gh("upload")
        .args(sums.keys().map(|file| folder.join(file)))
        .arg("--clobber"))?;
    report(
        &[("state", "draft")],
        &format!("Uploaded {} files to the {tag} draft.", sums.len()),
    )
}

fn compare(expected: &Sums, downloaded: &Path) -> Result<()> {
    let mut found = publish_files::sums_of(downloaded)?;
    let list = downloaded.join(publish_files::SUMS);
    if list.is_file() {
        found.insert(publish_files::SUMS.into(), publish_files::digest(&list)?);
    }
    for file in expected.keys().chain(found.keys()) {
        if expected.get(file) != found.get(file) {
            return Err(format!("{file} differs from the tested file. The draft stays.").into());
        }
    }
    Ok(())
}

/// Download the draft, compare every file and make the release public.
pub fn finish(folder: &Path) -> Result<()> {
    if let Err(why) = allowed(|name| env::var(name).ok()) {
        return stop(&why);
    }
    let release = Release::read()?;
    let tag = &release.tag;
    let sums = publish_files::read(folder, &release.version)?;
    if !release.tag_pushed()? {
        return Err(format!("{tag} is not on GitHub. Make the draft first.").into());
    }
    match release.state()? {
        State::Missing => return Err(format!("There is no draft for {tag}").into()),
        State::Published => {
            return report(
                &[("state", "published")],
                &format!("{tag} is already published. Nothing was changed."),
            );
        }
        State::Draft { .. } => {}
    }
    let downloaded = env::temp_dir().join(format!("oxidal-draft-{}", std::process::id()));
    fs::create_dir(&downloaded)?;
    let compared = run(release.gh("download").arg("--dir").arg(&downloaded))
        .and_then(|()| compare(&sums, &downloaded));
    fs::remove_dir_all(&downloaded)?;
    compared?;
    run(release.gh("edit").args(["--draft=false", "--latest"]))?;
    if release.state()? != State::Published {
        return Err(format!("GitHub still shows {tag} as a draft").into());
    }
    report(
        &[("state", "published")],
        &format!(
            "Published https://github.com/{}/releases/tag/{tag}",
            release.repository
        ),
    )
}

#[test]
fn publishes_only_when_turned_on_for_a_push_to_main() {
    let with = |settings: &'static [(&str, &str)]| {
        allowed(|name| {
            settings
                .iter()
                .find(|(setting, _)| *setting == name)
                .map(|(_, value)| (*value).to_owned())
        })
    };
    assert!(with(&[]).is_err());
    assert!(with(&[(SWITCH, "")]).is_err());
    assert!(with(&[(SWITCH, "off")]).is_err());
    assert!(with(&[(SWITCH, "on")]).is_ok());
    const ACTIONS: (&str, &str) = ("GITHUB_ACTIONS", "true");
    assert!(with(&[(SWITCH, "on"), ACTIONS]).is_err());
    assert!(
        with(&[
            (SWITCH, "on"),
            ACTIONS,
            ("GITHUB_EVENT_NAME", "pull_request"),
            ("GITHUB_REF", "refs/pull/1/merge")
        ])
        .is_err()
    );
    assert!(
        with(&[
            (SWITCH, "on"),
            ACTIONS,
            ("GITHUB_EVENT_NAME", "push"),
            ("GITHUB_REF", "refs/heads/main")
        ])
        .is_ok()
    );
}
