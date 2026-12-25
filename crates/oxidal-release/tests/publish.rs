// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Rehearse whole releases without GitHub. A bare repository stands in for the
//! remote, and small scripts stand in for the GitHub, Cargo and pnpm commands.
#![cfg(unix)]
use std::{
    env, fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Command, Output},
};

/// Keeps each release as a folder. `fail-upload` breaks one upload halfway,
/// and `damage` changes a file as it is stored.
const GH: &str = r#"#!/bin/sh
set -eu
echo "$*" >> "$STORE/log"
test "$1" = release
action=$2 tag=$3
test "$4 $5" = "--repo example/oxidal"
shift 5
release="$STORE/$tag"
if [ "$action" != create ] && [ ! -d "$release" ]; then
  echo "release not found" >&2
  exit 1
fi
case $action in
view)
  printf '{"isDraft":%s,"assets":[' "$(cat "$release/draft")"
  comma=
  for file in "$release"/files/*; do
    [ -e "$file" ] || continue
    printf '%s{"name":"%s"}' "$comma" "${file##*/}"
    comma=,
  done
  echo ']}'
  ;;
create | edit)
  mkdir -p "$release/files"
  [ "$action" = edit ] || echo true > "$release/draft"
  while [ $# -gt 0 ]; do
    case $1 in
    --notes-file) cp "$2" "$release/notes"; shift ;;
    --draft=false) echo false > "$release/draft" ;;
    esac
    shift
  done
  ;;
delete-asset) rm "$release/files/$1" ;;
upload)
  test "$(cat "$release/draft")" = true
  for file in "$@"; do
    [ -f "$file" ] || continue
    cp "$file" "$release/files/"
    if [ -e "$STORE/fail-upload" ]; then
      rm "$STORE/fail-upload"
      exit 1
    fi
  done
  if [ -e "$STORE/damage" ]; then
    rm "$STORE/damage"
    echo damaged >> "$release/files/SHA256SUMS"
  fi
  ;;
download)
  while [ "$1" != --dir ]; do shift; done
  cp "$release"/files/* "$2"
  ;;
*) exit 2 ;;
esac
"#;
const CARGO: &str = "#!/bin/sh\necho 'serde v1.0.0|MIT|https://github.com/serde-rs/serde'\n";
const PNPM: &str =
    "#!/bin/sh\necho '{\"MIT\": [{\"name\": \"react\", \"versions\": [\"19.0.0\"]}]}'\n";

struct Rehearsal {
    root: PathBuf,
    /// The version in this checkout, which its last release tag names too.
    first: String,
}

impl Drop for Rehearsal {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

impl Rehearsal {
    fn new(name: &str) -> Self {
        let root = env::temp_dir().join(format!("oxidal-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("store")).unwrap();
        fs::create_dir_all(root.join("programs")).unwrap();
        for (program, script) in [("gh", GH), ("cargo", CARGO), ("pnpm", PNPM)] {
            let file = root.join("programs").join(program);
            fs::write(&file, script).unwrap();
            fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        }
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let main = root.join("main");
        let mut files: Vec<_> = [
            "CHANGELOG.md",
            "Cargo.lock",
            "Cargo.toml",
            "LICENSE",
            "NOTICE",
            "THIRD_PARTY.md",
            "apps/storybook/package.json",
            "apps/web/package.json",
            "native/hold/CMakeLists.txt",
            "native/pitch/CMakeLists.txt",
            "native/swell/CMakeLists.txt",
            "native/tone3000/sources.json",
            "os/VERSION",
            "os/manifests/base.json",
            "package.json",
            "packages/ui/package.json",
            "thirdparty/demucs-onnx/onnxruntime/LICENSE",
            "thirdparty/demucs-onnx/onnxruntime/ThirdPartyNotices.txt",
        ]
        .map(PathBuf::from)
        .into();
        for entry in fs::read_dir(source.join("crates")).unwrap() {
            let file = Path::new("crates")
                .join(entry.unwrap().file_name())
                .join("Cargo.toml");
            if source.join(&file).is_file() {
                files.push(file);
            }
        }
        for file in files {
            fs::create_dir_all(main.join(&file).parent().unwrap()).unwrap();
            fs::copy(source.join(&file), main.join(&file)).unwrap();
        }
        fs::write(main.join(".gitignore"), ".local/\n").unwrap();
        let first = fs::read_to_string(main.join("os/VERSION")).unwrap();
        let rehearsal = Self {
            root,
            first: first.trim().to_owned(),
        };
        rehearsal.git("", &["init", "-q", "--bare", "-b", "main", "remote.git"]);
        rehearsal.git("main", &["init", "-q", "-b", "main"]);
        rehearsal.git("main", &["remote", "add", "origin", "../remote.git"]);
        rehearsal.git("main", &["add", "."]);
        rehearsal.commit("feat: first release");
        let tag = format!("v{}", rehearsal.first);
        rehearsal.git("main", &["tag", &tag]);
        rehearsal.git("main", &["push", "-q", "origin", "main", &tag]);
        rehearsal
    }

    fn git(&self, folder: &str, args: &[&str]) -> String {
        let output = Command::new("git")
            .current_dir(self.root.join(folder))
            .args(["-c", "user.name=Release test", "-c"])
            .args(["user.email=release-test@example.invalid", "-c"])
            .args(["commit.gpgSign=false", "-c", "tag.gpgSign=false"])
            .args(args)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout).unwrap().trim().to_owned()
    }

    fn commit(&self, title: &str) {
        self.git("main", &["commit", "-q", "--allow-empty", "-m", title]);
    }

    fn push(&self, title: &str) {
        self.commit(title);
        self.git("main", &["push", "-q", "origin", "main"]);
    }

    fn tool(&self, folder: &str, switch: Option<&str>, args: &[&str]) -> Output {
        let path = format!(
            "{}:{}",
            self.root.join("programs").display(),
            env::var("PATH").unwrap()
        );
        let mut command = Command::new(env!("CARGO_BIN_EXE_oxidal-release"));
        // This test may itself run in GitHub Actions.
        for name in ["GITHUB_ACTIONS", "GITHUB_OUTPUT", "GITHUB_STEP_SUMMARY"] {
            command.env_remove(name);
        }
        command.env_remove("OXIDAL_RELEASES");
        if let Some(switch) = switch {
            command.env("OXIDAL_RELEASES", switch);
        }
        command
            .current_dir(self.root.join(folder))
            .env("PATH", path)
            .env("STORE", self.root.join("store"))
            .env("GITHUB_REPOSITORY", "example/oxidal")
            .args(args)
            .output()
            .unwrap()
    }

    /// Run the tool with releases turned on, and return what it printed.
    fn run(&self, folder: &str, args: &[&str]) -> String {
        let output = self.tool(folder, Some("on"), args);
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout).unwrap()
    }

    fn fails(&self, folder: &str, args: &[&str]) -> String {
        let output = self.tool(folder, Some("on"), args);
        assert!(!output.status.success(), "{args:?} should fail");
        String::from_utf8(output.stderr).unwrap()
    }

    /// The next version of the given size after the first release.
    fn next(&self, bump: usize) -> String {
        let mut parts: Vec<u64> = self
            .first
            .split('.')
            .map(|part| part.parse().unwrap())
            .collect();
        parts[bump] += 1;
        parts[bump + 1..].fill(0);
        format!("{}.{}.{}", parts[0], parts[1], parts[2])
    }

    /// Prepare, check out, build and collect a candidate in its own checkout,
    /// as the separate jobs of one CI run do.
    fn build(&self, folder: &str, version: &str) {
        self.git("", &["clone", "-q", "remote.git", folder]);
        let printed = self.run(folder, &["candidate", "create", ".local/candidate"]);
        assert!(
            printed.contains(&format!("Prepared v{version} ")),
            "{printed}"
        );
        let tag = format!("refs/tags/v{version}");
        self.git(
            folder,
            &[
                "fetch",
                "-q",
                ".local/candidate/candidate.bundle",
                &format!("{tag}:{tag}"),
            ],
        );
        self.git(folder, &["checkout", "-q", "--detach", &tag]);

        let checkout = self.root.join(folder);
        let artifacts = checkout.join(".local/artifacts");
        let commit = self.git(folder, &["rev-parse", "HEAD"]);
        for arch in ["amd64", "arm64"] {
            let bundle = artifacts.join("bundle");
            let notices = bundle.join("splitter/current/notices");
            fs::create_dir_all(&notices).unwrap();
            for file in ["LICENSE", "NOTICE", "THIRD_PARTY.md"] {
                fs::copy(checkout.join(file), bundle.join(file)).unwrap();
            }
            for file in ["LICENSE", "ThirdPartyNotices.txt"] {
                fs::copy(
                    checkout
                        .join("thirdparty/demucs-onnx/onnxruntime")
                        .join(file),
                    notices.join(format!("ONNX-Runtime-{file}")),
                )
                .unwrap();
            }
            fs::write(
                bundle.join("manifest.json"),
                format!(
                    r#"{{"source_revision":"{commit}","working_tree":"clean","toolchains":{{"rust":"1"}}}}"#
                ),
            )
            .unwrap();
            fs::write(
                artifacts.join(format!("oxidal_{version}_{arch}.deb")),
                format!("{arch} package from {commit}"),
            )
            .unwrap();
            fs::write(
                artifacts.join(format!("oxidal-web_{version}_all.deb")),
                format!("web package made on {arch}"),
            )
            .unwrap();
            self.run(folder, &["record", arch]);
            // Uploading and downloading moves each job's files to one folder.
            let download = checkout.join(".local/downloads").join(arch);
            fs::create_dir_all(download.parent().unwrap()).unwrap();
            fs::rename(&artifacts, download).unwrap();
        }
        for image in ["rpi5-arm64", "pc-amd64"] {
            let images = checkout.join(".local/images");
            fs::create_dir_all(&images).unwrap();
            for end in ["img.xz", "packages.tsv", "sources.tsv"] {
                let name = format!("oxidal-os-{version}-{image}.{end}");
                fs::write(images.join(name), format!("{image} {end}")).unwrap();
            }
            self.run(folder, &["record", image]);
            fs::rename(&images, checkout.join(".local/downloads").join(image)).unwrap();
        }
        self.run(folder, &["collect", ".local/downloads", ".local/release"]);
        for image in ["rpi5-arm64", "pc-amd64"] {
            let name = format!("oxidal-os-{version}-{image}.img.xz");
            assert!(checkout.join(".local/release").join(name).is_file());
        }
    }

    fn draft(&self, folder: &str) -> String {
        self.run(folder, &["publish", "draft", ".local/release"])
    }

    fn finish(&self, folder: &str) -> String {
        self.run(folder, &["publish", "finish", ".local/release"])
    }

    fn stored(&self, version: &str, file: &str) -> String {
        fs::read_to_string(
            self.root
                .join("store")
                .join(format!("v{version}"))
                .join(file),
        )
        .unwrap()
    }

    fn remote_tags(&self) -> String {
        self.git("remote.git", &["tag", "--list"])
    }
}

#[test]
fn publishes_the_tested_files_and_leaves_main_alone() {
    let test = Rehearsal::new("normal");
    test.push("fix: keep <long> tails");
    let main = test.git("remote.git", &["rev-parse", "main"]);
    let version = test.next(2);
    test.build("run", &version);
    // Nothing is public before publishing.
    assert!(!test.remote_tags().contains(&format!("v{version}")));
    assert!(test.draft("run").contains("draft"));
    assert_eq!(test.stored(&version, "draft"), "true\n");
    assert!(test.finish("run").contains("Published"));
    assert_eq!(test.stored(&version, "draft"), "false\n");
    assert_eq!(
        test.stored(&version, "notes"),
        format!("# Oxidal {version}\n\n## Fixes\n\n- keep \\<long> tails\n")
    );
    let commit = test.git(
        "remote.git",
        &["rev-parse", &format!("v{version}^{{commit}}")],
    );
    assert_eq!(
        test.stored(&version, &format!("files/oxidal_{version}_arm64.deb")),
        format!("arm64 package from {commit}")
    );
    assert_eq!(
        test.stored(&version, &format!("files/oxidal-web_{version}_all.deb")),
        "web package made on amd64"
    );
    let sums = test.stored(&version, "files/SHA256SUMS");
    assert_eq!(sums.lines().count(), 10, "{sums}");
    assert!(sums.contains(&format!("oxidal-{version}.spdx.json")));
    assert_eq!(test.git("remote.git", &["rev-parse", "main"]), main);
    assert_eq!(
        test.git("remote.git", &["rev-parse", &format!("{commit}^")]),
        main
    );
    assert_eq!(
        test.git("remote.git", &["show", &format!("{commit}:os/VERSION")]),
        version
    );

    // Publishing again changes nothing.
    let log = fs::read_to_string(test.root.join("store/log")).unwrap();
    assert!(test.draft("run").contains("already published"));
    assert!(test.finish("run").contains("already published"));
    let after = fs::read_to_string(test.root.join("store/log")).unwrap();
    assert!(
        after[log.len()..]
            .lines()
            .all(|line| line.starts_with("release view ")),
        "{after}"
    );

    // The next release follows the tag, although main still has the old version,
    // and keeps the earlier notes.
    test.push("feat: add a looper");
    let mut parts: Vec<_> = version.split('.').map(str::to_owned).collect();
    parts[1] = (parts[1].parse::<u64>().unwrap() + 1).to_string();
    parts[2] = "0".into();
    let next = parts.join(".");
    test.build("second", &next);
    let log = test.git("second", &["show", "HEAD:CHANGELOG.md"]);
    let headings: Vec<_> = log
        .lines()
        .filter(|line| line.starts_with("# Oxidal "))
        .take(3)
        .collect();
    assert_eq!(
        headings,
        [&next, &version, &test.first].map(|v| format!("# Oxidal {v}"))
    );
}

#[test]
fn releases_every_new_commit() {
    let test = Rehearsal::new("every");
    let create = ["candidate", "create", ".local/candidate"];
    assert!(test.run("main", &create).contains("already contains"));
    test.push("docs: explain setup");
    test.push("fix(ci): repair a workflow");
    let version = test.next(2);
    assert!(
        test.run("main", &create)
            .contains(&format!("Prepared v{version} "))
    );
}

#[test]
fn stops_when_paused() {
    let test = Rehearsal::new("paused");
    test.push("fix: restore playback");
    let version = test.next(2);
    test.build("run", &version);
    for switch in [None, Some(""), Some("off")] {
        for step in ["draft", "finish"] {
            let output = test.tool("run", switch, &["publish", step, ".local/release"]);
            assert!(output.status.success());
            assert!(String::from_utf8_lossy(&output.stdout).contains("paused"));
        }
    }
    assert!(!test.remote_tags().contains(&format!("v{version}")));
    assert!(
        !test.root.join("store/log").exists(),
        "GitHub was not called"
    );
}

#[test]
fn leaves_a_newer_commit_to_its_own_run() {
    let test = Rehearsal::new("newer");
    test.push("fix: first change");
    let version = test.next(2);
    test.build("run", &version);
    test.push("fix: second change");
    assert!(test.draft("run").contains("newer commit"));
    assert!(!test.remote_tags().contains(&format!("v{version}")));
    assert!(
        test.fails("run", &["publish", "finish", ".local/release"])
            .contains("draft first")
    );

    // The newer run has both changes. An older one cannot reuse its version.
    test.build("newer", &version);
    test.draft("newer");
    test.finish("newer");
    let notes = test.stored(&version, "notes");
    assert!(notes.contains("first change") && notes.contains("second change"));
    let error = test.fails("run", &["publish", "draft", ".local/release"]);
    assert!(error.contains("already used"), "{error}");
}

#[test]
fn continues_a_draft_after_a_failed_upload() {
    let test = Rehearsal::new("retry");
    test.push("fix: restore playback");
    let version = test.next(2);
    test.build("run", &version);
    fs::write(test.root.join("store/fail-upload"), "").unwrap();
    test.fails("run", &["publish", "draft", ".local/release"]);
    assert_eq!(test.stored(&version, "draft"), "true\n");
    // An incomplete draft is never published.
    let error = test.fails("run", &["publish", "finish", ".local/release"]);
    assert!(error.contains("differs"), "{error}");
    assert_eq!(test.stored(&version, "draft"), "true\n");

    // The tag is public, so a retry finishes it even after main moved on.
    test.push("docs: unrelated change");
    let stray = test.root.join(format!("store/v{version}/files/stray.txt"));
    fs::write(&stray, "left over").unwrap();
    fs::write(test.root.join("store/damage"), "").unwrap();
    test.draft("run");
    assert!(!stray.exists());
    let error = test.fails("run", &["publish", "finish", ".local/release"]);
    assert!(error.contains("differs"), "{error}");
    test.draft("run");
    assert!(test.finish("run").contains("Published"));
}

#[test]
fn prepares_the_same_candidate_again_after_its_tag_was_pushed() {
    let test = Rehearsal::new("resume");
    test.push("fix: restore playback");
    let version = test.next(2);
    test.build("run", &version);
    let commit = test.git("run", &["rev-parse", "HEAD"]);
    fs::write(test.root.join("store/fail-upload"), "").unwrap();
    test.fails("run", &["publish", "draft", ".local/release"]);

    // Running every job again finds the pushed tag instead of a new version.
    test.build("resumed", &version);
    assert_eq!(test.git("resumed", &["rev-parse", "HEAD"]), commit);
    test.draft("resumed");
    assert!(test.finish("resumed").contains("Published"));
}

#[test]
fn prepares_the_same_commit_on_every_computer() {
    let test = Rehearsal::new("same");
    test.push("feat!: replace the preset format");
    let version = test.next(0);
    test.build("one", &version);
    test.build("two", &version);
    assert_eq!(
        test.git("one", &["rev-parse", "HEAD"]),
        test.git("two", &["rev-parse", "HEAD"])
    );
    // The person's own checkout keeps its branch, files and tags.
    test.run("main", &["candidate", "create", ".local/candidate"]);
    assert_eq!(test.git("main", &["branch", "--show-current"]), "main");
    assert_eq!(test.git("main", &["status", "--porcelain"]), "");
    assert_eq!(
        test.git("main", &["tag", "--list"]),
        format!("v{}", test.first)
    );
}
