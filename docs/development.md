# Development and delivery

Use the pinned Node 22.21.0, pnpm 10.32.1 and Rust 1.95.0 toolchains. `pnpm bootstrap` installs locked dependencies and local verification tools. `pnpm hooks:install` installs repository hooks without replacing a different existing hooks configuration.

- `pnpm check` runs Rust formatting, Clippy, tests, contract drift checks, web formatting/lint/type/unused checks, unit tests, production build, OS fixture checks, tooling tests, dependency checks and browser e2e.
- Stop any running preview/dev server first; tests own ports 3210 and 5173.
- Run `pnpm guardrails:prove` separately to verify negative lint/type/format/unused fixtures.
- When a development server is already running, set `OXIDAL_E2E_API_PORT` and `OXIDAL_E2E_WEB_PORT` to two available local ports for the release check.
- Media tests exercise the real free-space reserve on the filesystem containing their temporary directory.

Commits use a single Conventional Commit title, at most 100 characters, with no body. Use a GitHub noreply identity when personal email privacy is required. Stage and review only product files. Repository boundary checks reject private workspace paths and obvious credentials/local paths; they supplement review and are not a comprehensive secret detector.

## Push to main

```sh
pnpm push:main
```

Use this instead of `git push`. A Mac cannot run the Linux audio engine, and the pre-push hook does not run the browser tests, so a commit that passes locally can still fail on GitHub. The command:

1. runs the pre-push hook, then sends the commit to a temporary `check/` branch. A plain `git push` connects first, and GitHub can close that connection while the hook runs;
2. waits for every check in the [CI workflow](../.github/workflows/ci.yml), which takes about 45 minutes; and
3. moves `main` to that commit and deletes the branch.

If a check fails, the command names it at once and `main` stays as it is. Fix it, commit, and run the command again. If a runner failed rather than the code, use **Re-run failed jobs** on GitHub and run the command again for the same commit. A `check/` branch never makes a release. `main` runs the checks once more, because it tests the files it releases.

## Releases

The [CI workflow](../.github/workflows/ci.yml) runs every check and build. On `main` it can also publish a release from the same files. Oxidal has one version for the Rust workspace, web packages, native effects and OS.

Every push to `main` with a new commit makes a release. The commit titles decide how the version grows, and the largest step wins.

| Commit title since the last release      | Next version |
| ---------------------------------------- | ------------ |
| Any type with `!`, such as `feat!:`      | Major        |
| `feat:`                                  | Minor        |
| Anything else, such as `fix:` or `docs:` | Patch        |

A title with the scope `ci`, `release`, `storybook` or `test` counts as a patch. The notes list every change. Squash, merge and rebase all work, because every commit since the last release is read. Merge commits themselves are left out.

```mermaid
flowchart LR
    Version[Choose version] --> Candidate[Version commit and tag, not pushed]
    Candidate --> Checks[Checks]
    Candidate --> Packages[Build and test packages]
    Checks --> Result[All checks]
    Packages --> Result
    Result --> Files[Collect tested files]
    Files --> Draft[Push the tag, upload a draft]
    Draft --> Compare[Download and compare]
    Compare --> Release[Publish]
```

- **`main` is never changed.** The version files and CHANGELOG entry are in one commit that only the release tag leads to. `main` keeps an older version number, and the next version follows the newest tag. A local build shows the newest release it contains, followed by `dev`.
- **The published files are the tested files.** Each build job records the checksums right after its tests. Collecting refuses a file without a record.
- **Some checks do not hold up a release.** The Mac code checks are a run of their own, so a missing Mac runner does not mark CI as failed. The Storybook layouts at every size and the PC half of the browser tests on a real rig run every Sunday (UTC). To run them sooner, start the CI workflow by hand on `main`. That never publishes a release. A fault found there still needs a fix.
- **A failed release can continue.** Use **Re-run failed jobs** on the same run. It replaces files in the unpublished draft. A published release is never changed.
- **A newer push to `main`** stops older checks and gets its own release. It never stops a release that is being published.

### Turn releases on or off

Releases are paused until the repository variable `OXIDAL_RELEASES` is `on`. Set it under **Settings → Secrets and variables → Actions → Variables**. Any other value pauses them again. The checks and builds still run.

### Files in a release

| File                                                                       | Contents                                                                                                               |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `oxidal_VERSION_amd64.deb`, `oxidal_VERSION_arm64.deb`                     | Always included                                                                                                        |
| `oxidal-web_…`, `oxidal-appliance_…`                                       | When the build makes them                                                                                              |
| `oxidal-os-VERSION-rpi5-arm64.img.xz`, `oxidal-os-VERSION-pc-amd64.img.xz` | Always included, each with a `.packages.tsv` list of exact versions and a `.sources.tsv` list of where their source is |
| `oxidal-os-rpi5-sources-….tar`                                             | Source of the packages Raspberry Pi changed. Only in the first release that uses those versions; later ones link to it |
| `oxidal-VERSION.spdx.json`                                                 | The open-source software in the packages, in [SPDX](https://spdx.dev) format                                           |
| `SHA256SUMS`                                                               | Checksums of the other files                                                                                           |

Each file also has a GitHub attestation. `gh attestation verify <file> --repo oxidalhq/oxidal` shows the commit and workflow that built it.

### Try it locally

CI uses the same commands. Run them at the repository root with rust-script 0.36.0. Only `publish` contacts GitHub, and it stops unless `OXIDAL_RELEASES` is `on`.

| `rust-script scripts/release.rs …`                  | What it does                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `candidate`                                         | Previews the next version and its notes. Needs a clean checkout                      |
| `candidate create .local/candidate`                 | Writes the version commit and tag to a Git bundle. Your checkout stays as it is      |
| `record amd64`                                      | Records the packages in `.local/artifacts/` after their tests                        |
| `collect <downloads> <new folder>`                  | Gathers the recorded files, package inventory and checksums                          |
| `publish draft <folder>`, `publish finish <folder>` | The two publishing steps. Leave these to CI                                          |
| `check-versions`                                    | Checks that every file names the same version                                        |
| `check-workflows`                                   | Checks the workflows with a pinned [actionlint](https://github.com/rhysd/actionlint) |
| `plan --latest`, `notes --latest`                   | Prints only the next version, or only the notes                                      |

`cargo test -p oxidal-release` rehearses whole releases against a local repository: a normal release, a release for every kind of commit, paused, a newer commit, a failed upload with a retry, and an already published version.

### Build packages

`pnpm build:linux` builds the complete Linux bundle in Docker on Debian 12; add `arm64 x64` for both processor types, and `--allow-modified` to test uncommitted changes. `rust-script scripts/release.rs test-linux` then starts each built bundle on Debian 12 and 13 and Ubuntu 24.04 and 26.04. `pnpm build:packages` packs the bundles as `.deb` files, and `pnpm test:packages` installs and removes them on the same four systems; add a name such as `ubuntu:26.04` to test one. Run `rust-script scripts/release.rs verify <unpacked-bundle-directory>` to verify its manifest, required files and checksums, using the same command as CI. This is not a flashable Pi image.

To get test packages for a branch, start **Platform builds** by hand on the Actions page and choose the branch. The `oxidal-deb-amd64` and `oxidal-deb-arm64` downloads are kept for 14 days.

### Native checks in parts

`pnpm native:check` runs everything. CI runs these parts side by side, and they work locally too: `library`, `rust`, `editor` and `mixed`. The browser parts accept Playwright project names, such as `pnpm native:check mixed chromium mobile`.

Physical audio, gapless switching/trails, real MIDI transport, target-phone performance, image boot and recovery require independent qualification. Use a fresh SD card for Pi tests and preserve any existing working installation.

## Technology stack

| Area                  | Technologies                                      |
| --------------------- | ------------------------------------------------- |
| Audio engine and API  | Rust, Axum, Tokio                                 |
| Audio and plugins     | ALSA, Lilv, LV2, NAM, native TONE3000 integration |
| Browser interface     | React, TypeScript, Vite, Tailwind CSS             |
| Design system         | React, Storybook                                  |
| Raspberry Pi image    | Raspberry Pi OS Lite, systemd, NetworkManager     |
| Local HTTPS and proxy | nginx, mDNS                                       |
| Build and checks      | pnpm, Cargo, CMake, Docker                        |

## Dependency ownership

The app and Storybook use `@oxidal/design-system` from `packages/ui`. Radix primitives, the shared Tailwind theme and class utilities belong to that package. The app declares its own direct imports, including React, Phosphor icons, Recharts, Ajv and xterm. The workspace locks the JavaScript packages in `pnpm-lock.yaml`.

The LV2 crate uses `url` for plugin resource URLs. Its Linux worker feature enables the device crate and Tokio alongside ALSA support. Rust versions and features are recorded in the crate manifests and `Cargo.lock`.

`node scripts/dependencies.mjs` runs the Rust advisory and licence checks, checks for unused Rust dependencies, and audits the pnpm lockfile at the high-severity threshold. The root check runs this before the browser suite. [Third-party licensing](../THIRD_PARTY.md)

## Automatic Markdown formatting

Prettier 3.9.10 formats Markdown and tables consistently. `pnpm format:md` formats the documentation tree; `pnpm format:md:check` checks it. The aggregate `pnpm check` includes Markdown formatting checks.

Installed pre-commit hooks automatically format staged Markdown with pinned `git-format-staged` 4.0.2. Only staged content enters the commit; unstaged edits remain unstaged, including in partially staged files. Formatting conflicts leave the working file intact. Run `pnpm install --frozen-lockfile` and `pnpm hooks:install` in each new checkout/worktree before committing. This requires Node, pnpm and Python 3, already part of the development environment.

VS Code settings enable Markdown format-on-save and recommend `esbenp.prettier-vscode`. Install that recommended extension for editor formatting; the Git hook works independently of the editor. Generated/dependency/build trees are excluded. Never replace formatting with a manual table-alignment step.

## Preset-library verification

`pnpm check` includes the native reader/store tests, HTTP integration tests, a real daemon termination/restart test, and Playwright desktop/mobile upload/download flows. Tests use isolated temporary storage. The browser flows exercise real file upload, deduplication, a second tab, reload, byte-exact download and rejected corrupt input while checking that the rig remains unchanged. They also run accessibility and horizontal-overflow checks. API tests cover storage failure, oversized uploads and cross-origin rejection. No auxiliary test runner is needed.

The committed native fixtures are tiny project-authored JUCE files without model weights. An optional, ignored-by-default Rust test qualifies all eight hash-pinned upstream factory files when separately available; see [fixture sources and the repeatable command](../crates/oxidal-presets/tests/fixtures/README.md). Ordinary checks require neither those assets nor an upstream checkout. A skipped external-corpus test is not factory qualification; record its explicit run separately.

`pnpm dev` and `pnpm preview` retain originals in `.local/presets`. Direct daemon launches can set `OXIDAL_PRESET_DIR`; the default is `.local/presets` relative to the working directory. Do not point tests at a user's library. These flows qualify storage and control behavior, not native preset editing/playback or physical audio.

## Control-preview regression coverage

- The ordinary `pnpm check` suite exercises edit ownership, sequence conflicts, exact terminal values, bounded receipts, cancel/expiry rollback, MIDI/preset takeover and recovery after transport failure.
- Browser cases use two clients and the real daemon, and deliberately wait for the real 30-second lease on desktop and mobile emulation.
- They cover navigation cancellation, a disconnected preview, retained local draft without replay, and accessibility/overflow with the editor open.
- The lease tests add about one minute to the suite; no test-only timeout setting or separate test script is needed.

## Optional Linux LV2 qualification

Install `liblilv-dev lv2-dev swh-lv2` on Debian/Ubuntu and run `pnpm lv2:check` for the native host and control-to-DSP graph suite. Linux CI runs the same gate after the standard checks. See [LV2 hosting](lv2.md) for supported plugins, graph semantics and current integration limits. Default macOS and cross-compilation checks keep the native feature disabled.

### Browser tests alongside a running preview

The maintained Playwright suite always starts its own daemon and web server. To
leave an existing preview running, choose a separate pair of unused loopback ports:

```sh
OXIDAL_E2E_API_PORT=3211 OXIDAL_E2E_WEB_PORT=5174 pnpm test:e2e
```

The API proxy and browser requests use that pair together. Defaults remain 3210
and 5173; occupied test ports fail rather than reusing a potentially unrelated
server or its preset library. Native-worker qualification flags remain unchanged.

### Shared UI runtime contracts

The product imports runtime UI through `@oxidal/design-system` exports. Reference
screens and `*.demo.tsx`, `*.fixtures.ts` and `*.data.ts` are Storybook inputs;
they must not supply product state. The existing product stores, edit queues and
shared feeds retain ownership of audio, media, jobs and saved data.

`RigSurface` accepts confirmed comparison, scenes and transition settings, with
explicit request callbacks. A comparison request does not change its hearing
indicator until readback. Supply the complete product change list and Discard
command when state extends beyond the visual route. Route projections are not
lossless audio transactions. Shared numeric fields report values; the product
queue owns preview, commit, cancel, session identity and stale-response guards.
Relative touch adjustment keeps Fine, restore and pointer-cancellation behaviour.

`PracticePanel` reads a complete confirmed value and emits only explicit edits;
mounting another view never sends defaults. `StemWorkspace` reads the confirmed
mix and delegates runtime Undo/Redo to its shared owner. Its bounded local history
is for isolated editors/stories. `VenueEq` reads confirmed output/profile state
and emits no audio commands on mount or remote readback. Profile writes are
requests to the product store; they must be confirmed before selection changes.

The AppShell reads one shared monitor feed through the product adapter. Simple
health stays visible with the sticky masthead; Detailed shows the full strip.
Navigation retains the product's leave guards and existing hash aliases.

### Product layout review

`pnpm --dir apps/web layout` checks the actual product pages, rather than the
Storybook examples, at the six representative Storybook widths in Default,
Night, Sunlight and E-paper, in both orientations. It reuses the isolated
Playwright daemon/web servers and the port overrides above. These are Chromium
viewport checks; existing functional WebKit coverage and physical phone/e-paper
acceptance remain separate.

- The initial sweep visits the stopped Rig, Guitars, Levels and existing Library and Settings sections.
- It verifies content/theme readiness and reports horizontal overflow, visible control geometry and page errors, attaching full-page captures for findings and a JSON report for every case.
- A failure does not stop inspection of later surfaces.
- The command fails when findings exist; it is not a visual approval or an audio measurement.
- Add populated rigs, Stage, overlays and new sections as their product integrations land.
- Reviewers distinguish primary touch targets from secondary compact controls when classifying geometry findings.

Run a focused case while developing:

```sh
pnpm --dir apps/web layout --project=iphone-16 --grep 'default · portrait'
```

The layout command is separate from root checks while its existing-product
baseline is being established; no existing failures are suppressed as passes.

## Import order

ESLint enforces import order using `eslint-plugin-simple-import-sort`, with one
configuration shared by tooling, web, Storybook and the UI package. Keep external
packages/Node built-ins first, `@oxidal/*` workspace libraries second and relative
modules last, with one blank line between groups. Paths and named specifiers are
sorted automatically; type imports follow the same grouping. All imports belong
above executable declarations. Side-effect imports keep their relative order
within a group, including CSS initialization.

Run the package's `pnpm exec eslint . --fix`, followed by its Prettier formatter.
The repository VS Code settings enable ESLint fixes on explicit save. Prettier
handles formatting and does not compete with ESLint for import sorting.

The installed pre-push hook checks unused web exports with Knip, unused TypeScript locals and parameters in the web, design-system and Storybook projects, and Rust warnings with Clippy before scanning the repository boundary. It then finds every story that uses a changed file, runs its story tests, and checks its layout at phone, tablet and computer size. A change that reaches more than 200 stories checks every story, but only in the default display mode. That adds about eight minutes. Public library exports remain a reviewed API; the web Knip check is not a complete unused-export audit of the design system.
