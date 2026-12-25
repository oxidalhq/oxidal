// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Choose the next version from commit titles and prepare it for building.
//! See docs/development.md.
//!
//! The version commit is a child of the tested commit on main. Only its tag
//! leads to it, so main never changes. Everything is made in a temporary
//! repository: the checkout and its tags stay as they are.
use crate::{next_version, release_notes, versions};
use std::{
    env, fs,
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub const BUNDLE: &str = "candidate.bundle";
const BOT: &str = "github-actions[bot]";
const BOT_EMAIL: &str = "41898282+github-actions[bot]@users.noreply.github.com";

pub fn git(repo: &Path, args: &[&str]) -> Result<String> {
    finish(Command::new("git").arg("-C").arg(repo).args(args), None)
}

/// Run a command, optionally with input, and return what it printed.
fn finish(command: &mut Command, input: Option<&[u8]>) -> Result<String> {
    let mut child = command
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    if let (Some(input), Some(mut pipe)) = (input, child.stdin.take()) {
        pipe.write_all(input)?;
    }
    let output = child.wait_with_output()?;
    if !output.status.success() {
        return Err(format!(
            "{command:?} failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        )
        .into());
    }
    Ok(String::from_utf8(output.stdout)?.trim_end().to_owned())
}

/// The three numbers of a release tag such as v1.2.3. Other tags are ignored.
fn numbers(tag: &str) -> Option<[u64; 3]> {
    let version = tag.strip_prefix('v')?;
    next_version(version, &[]).ok()?;
    let mut parts = version.split('.').map(|part| part.parse().ok());
    Some([parts.next()??, parts.next()??, parts.next()??])
}

fn newest_first(tags: &str) -> Vec<&str> {
    let mut tags: Vec<_> = tags
        .lines()
        .filter_map(|tag| Some((numbers(tag)?, tag)))
        .collect();
    tags.sort_unstable();
    tags.into_iter().rev().map(|(_, tag)| tag).collect()
}

fn in_history(repo: &Path, commit: &str) -> Result<bool> {
    let status = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["merge-base", "--is-ancestor", commit, "HEAD"])
        .status()?;
    match status.code() {
        Some(0) => Ok(true),
        Some(1) => Ok(false),
        _ => Err(format!("Could not compare {commit} with the current commit").into()),
    }
}

/// The newest commit on this branch that a release contains. This is the
/// tagged commit, or the commit below it when the tag has its own version
/// commit.
fn released_commit(repo: &Path, tag: &str) -> Result<Option<String>> {
    let commit = git(
        repo,
        &[
            "rev-parse",
            "--verify",
            "--end-of-options",
            &format!("refs/tags/{tag}^{{commit}}"),
        ],
    )?;
    if in_history(repo, &commit)? {
        return Ok(Some(commit));
    }
    let line = git(repo, &["rev-list", "--parents", "-n1", &commit])?;
    if let Some(parent) = line.split(' ').nth(1)
        && in_history(repo, parent)?
    {
        return Ok(Some(parent.to_owned()));
    }
    Ok(None)
}

pub fn latest_release(repo: &Path) -> Result<String> {
    for tag in newest_first(&git(repo, &["tag", "--list", "v[0-9]*"])?) {
        if released_commit(repo, tag)?.is_some() {
            return Ok(tag.to_owned());
        }
    }
    Err("No release tag found in this history. Fetch the tags first.".into())
}

pub fn titles_since(repo: &Path, tag: &str) -> Result<Vec<String>> {
    let base = released_commit(repo, tag)?
        .ok_or_else(|| format!("{tag} is not in the history of the current commit"))?;
    let titles = git(
        repo,
        &[
            "log",
            "--no-merges",
            "--format=%s",
            &format!("{base}..HEAD"),
            "--",
        ],
    )?;
    Ok(titles.lines().map(str::to_owned).collect())
}

pub fn plan_since(repo: &Path, tag: &str) -> Result<String> {
    let version = tag
        .strip_prefix('v')
        .ok_or("Release tag must start with v")?;
    next_version(version, &titles_since(repo, tag)?)
}

/// What the next release would be. This changes nothing.
pub fn preview(repo: &Path) -> Result<serde_json::Value> {
    if git(repo, &["rev-parse", "--is-shallow-repository"])? != "false" {
        return Err("Fetch the full history first".into());
    }
    if !git(repo, &["status", "--porcelain", "--untracked-files=normal"])?.is_empty() {
        return Err("Release candidate requires a clean working tree".into());
    }
    let tag = latest_release(repo)?;
    let titles = titles_since(repo, &tag)?;
    let previous = tag.strip_prefix('v').ok_or("Invalid release tag")?;
    let version = next_version(previous, &titles)?;
    Ok(serde_json::json!({
        "previous_tag": tag,
        "source_revision": git(repo, &["rev-parse", "--verify", "HEAD"])?,
        "release_required": version != previous,
        "version": version,
        "notes": release_notes(&titles),
    }))
}

/// Pass values to later workflow steps, and show a line on the run's page.
pub fn report(outputs: &[(&str, &str)], summary: &str) -> Result<()> {
    println!("{summary}");
    let append = |variable: &str, text: String| -> Result<()> {
        if let Some(file) = env::var_os(variable) {
            fs::OpenOptions::new()
                .append(true)
                .create(true)
                .open(file)?
                .write_all(text.as_bytes())?;
        }
        Ok(())
    };
    let lines = outputs.iter().map(|(name, value)| {
        debug_assert!(!value.contains('\n'));
        format!("{name}={value}\n")
    });
    append("GITHUB_OUTPUT", lines.collect())?;
    append("GITHUB_STEP_SUMMARY", format!("{summary}\n\n"))
}

/// Add the version commit and its tag to the temporary repository.
fn commit_version(store: &Path, source: &str, version: &str, notes: &str, tag: &str) -> Result<()> {
    let log = git(store, &["show", &format!("refs/tags/{tag}:CHANGELOG.md")])? + "\n";
    versions::entry(&log, tag.trim_start_matches('v'))?;
    let log = format!("# Oxidal {version}\n\n{}\n\n{log}", notes.trim());
    versions::entry(&log, version)?;
    let mut edits = versions::changes(version)?;
    edits.insert("CHANGELOG.md".into(), log);

    // Preparing the same commit again gives the same version commit, whoever
    // runs it, so a retry can continue where an earlier run stopped.
    let date = git(store, &["show", "-s", "--format=%ct +0000", source])?;
    let index = store.join("candidate-index");
    let run = |args: &[&str], input: Option<&[u8]>| {
        finish(
            Command::new("git")
                .arg("-C")
                .arg(store)
                .args(["-c", "tag.gpgSign=false"])
                .args(args)
                .env("GIT_INDEX_FILE", &index)
                .env("GIT_AUTHOR_NAME", BOT)
                .env("GIT_AUTHOR_EMAIL", BOT_EMAIL)
                .env("GIT_AUTHOR_DATE", &date)
                .env("GIT_COMMITTER_NAME", BOT)
                .env("GIT_COMMITTER_EMAIL", BOT_EMAIL)
                .env("GIT_COMMITTER_DATE", &date),
            input,
        )
    };
    run(&["read-tree", source], None)?;
    for (path, text) in &edits {
        let listed = run(&["ls-files", "--stage", "--", path], None)?;
        let mode = listed
            .split(' ')
            .next()
            .filter(|mode| !mode.is_empty())
            .ok_or_else(|| format!("{path} is not in the source commit"))?;
        let blob = run(&["hash-object", "-w", "--stdin"], Some(text.as_bytes()))?;
        run(
            &[
                "update-index",
                "--cacheinfo",
                &format!("{mode},{blob},{path}"),
            ],
            None,
        )?;
    }
    let tree = run(&["write-tree"], None)?;
    let title = format!("chore(release): prepare Oxidal {version}");
    let commit = run(&["commit-tree", &tree, "-p", source, "-m", &title], None)?;
    run(
        &[
            "tag",
            "-a",
            &format!("v{version}"),
            "-m",
            &format!("Oxidal {version}"),
            &commit,
        ],
        None,
    )?;
    Ok(())
}

/// Write the version commit and tag for the current commit to a Git bundle.
pub fn create(folder: &Path) -> Result<()> {
    let repo = Path::new(".");
    let source = git(repo, &["rev-parse", "--verify", "HEAD"])?;
    let nothing = |why: &str| report(&[("tag", "")], &format!("No release: {why}"));

    // Release tags that already contain this commit.
    let listed = git(repo, &["tag", "--contains", &source, "--list", "v[0-9]*"])?;
    let mut own = None;
    for tag in newest_first(&listed) {
        let parents = git(
            repo,
            &[
                "rev-list",
                "--parents",
                "-n1",
                &format!("refs/tags/{tag}^{{commit}}"),
            ],
        )?;
        if parents.split(' ').nth(1) == Some(source.as_str()) {
            own = Some(tag);
            break;
        }
    }
    let plan = preview(repo)?;
    let tag = match (own, newest_first(&listed).first()) {
        // The tag was pushed, but its release may not be finished.
        (Some(tag), _) => tag.to_owned(),
        (None, Some(tag)) => return nothing(&format!("{tag} already contains this commit.")),
        _ if plan["release_required"] != true => {
            return nothing("nothing changed since the last one.");
        }
        _ => format!("v{}", plan["version"].as_str().ok_or("Missing version")?),
    };

    fs::create_dir_all(folder)?;
    let folder = folder.canonicalize()?;
    let store: PathBuf = folder.join("candidate.git");
    if store.exists() {
        fs::remove_dir_all(&store)?;
    }
    finish(
        Command::new("git")
            .args(["clone", "--quiet", "--bare", "--shared", "."])
            .arg(&store),
        None,
    )?;
    if own.is_none() {
        commit_version(
            &store,
            &source,
            tag.trim_start_matches('v'),
            plan["notes"].as_str().ok_or("Missing notes")?,
            plan["previous_tag"].as_str().ok_or("Missing tag")?,
        )?;
    }
    let reference = format!("refs/tags/{tag}");
    let bundle = folder.join(BUNDLE);
    finish(
        Command::new("git")
            .arg("-C")
            .arg(&store)
            .args(["bundle", "create", "--quiet"])
            .arg(&bundle)
            .args([&reference, &format!("^{source}")]),
        None,
    )?;
    let commit = git(&store, &["rev-parse", &format!("{reference}^{{commit}}")])?;
    fs::remove_dir_all(&store)?;
    report(
        &[("tag", &tag), ("commit", &commit), ("source", &source)],
        &format!("Prepared {tag} as {commit}. Nothing was published."),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn orders_versions_by_number_and_ignores_other_tags() {
        assert_eq!(
            newest_first("v1.9.0\nv1.10.0\nv2.0.0-beta\nv1.02.0\nvideo\nv1.10"),
            ["v1.10.0", "v1.9.0"]
        );
    }

    #[test]
    fn reads_changes_after_the_last_release() {
        let dir = env::temp_dir().join(format!(
            "oxidal-release-history-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        let run = |args: &[&str]| {
            let user = [
                "-c",
                "user.name=Release test",
                "-c",
                "user.email=release-test@example.invalid",
                "-c",
                "commit.gpgSign=false",
            ];
            git(&dir, &[&user, args].concat()).unwrap()
        };
        let commit = |title: &str| run(&["commit", "--allow-empty", "-qm", title]);
        run(&["init", "-q", "-b", "main"]);
        commit("feat: before release");
        assert!(latest_release(&dir).is_err());
        run(&["tag", "v1.0.0"]);
        commit("fix: after release");
        assert_eq!(
            titles_since(&dir, "v1.0.0").unwrap(),
            ["fix: after release"]
        );
        let plan = preview(&dir).unwrap();
        assert_eq!(plan["previous_tag"], "v1.0.0");
        assert_eq!(plan["version"], "1.0.1");
        assert_eq!(plan["release_required"], true);
        assert_eq!(plan["notes"], "## Fixes\n\n- after release\n\n");

        // A version commit that only its tag reaches still counts.
        run(&["checkout", "-q", "--detach"]);
        commit("chore(release): prepare Oxidal 1.0.1");
        run(&["tag", "v1.0.1"]);
        run(&["checkout", "-q", "main"]);
        assert_eq!(latest_release(&dir).unwrap(), "v1.0.1");
        assert_eq!(preview(&dir).unwrap()["release_required"], false);

        // Merge commits, squashed branches and rebased commits all count once.
        run(&["checkout", "-qb", "feature"]);
        commit("feat: add feature");
        run(&["checkout", "-q", "main"]);
        run(&[
            "merge",
            "--no-ff",
            "-qm",
            "Merge branch 'feature'",
            "feature",
        ]);
        commit("fix(ui): squashed change (#12)");
        let plan = preview(&dir).unwrap();
        assert_eq!(plan["version"], "1.1.0");
        assert_eq!(
            plan["notes"],
            "## Features\n\n- add feature\n\n## Fixes\n\n- squashed change (#12)\n\n"
        );
        // An older release can still be compared.
        assert_eq!(plan_since(&dir, "v1.0.0").unwrap(), "1.1.0");
        fs::write(dir.join("untracked"), b"not committed").unwrap();
        assert!(preview(&dir).is_err());
        assert!(plan_since(&dir, "1.0.0").is_err());
        assert!(titles_since(&dir, "missing").is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
