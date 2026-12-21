// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/// Generate canonical JSON Schema for browser validation and TypeScript generation.
/// @see docs/architecture.md
fn main() {
    println!(
        "{}",
        serde_json::to_string_pretty(&schemars::schema_for!(oxidal_api::Contract))
            .expect("schema serializes")
    );
}
