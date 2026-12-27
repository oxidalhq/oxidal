// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** Where the source, releases and licence live, and who wrote Oxidal. */
export const REPOSITORY = 'https://github.com/oxidalhq/oxidal';
export const AUTHOR = 'Richard Sentino';
export const LICENCE = 'AGPL-3.0';
/** The version in `package.json`. `main` keeps an older one. */
export const SOURCE_VERSION = __OXIDAL_VERSION__;
/** The release this build is, or for a build from `main` the newest one it contains. Releases are tagged `v` plus this. */
export const VERSION = __OXIDAL_RELEASE__ || SOURCE_VERSION;
/** Built from `main` after that release, not one of its downloads. */
export const DEVELOPMENT = VERSION !== SOURCE_VERSION;

/** Source commit of this interface. Empty in a development build. */
export const COMMIT = __OXIDAL_COMMIT__;
