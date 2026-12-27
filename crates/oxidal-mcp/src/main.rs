// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Speaks MCP over standard input and output, one JSON message on each line.
//! For development: a player connects to the device's own address instead.
use oxidal_mcp::{Access, Setup, Tools, respond};
use serde_json::{Value, json};
use std::io::{BufRead, Write};

fn main() {
    if let Err(why) = talk() {
        eprintln!("{why}");
        std::process::exit(2);
    }
}
fn talk() -> Result<(), String> {
    let mut tools = Tools::new(Access::from_env()?, Setup::from_env()?);
    let mut out = std::io::stdout().lock();
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Err(_) => {
                json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": "Not JSON"}})
            }
            Ok(message) => match respond(&mut tools, &message) {
                Some(reply) => reply,
                None => continue,
            },
        };
        if writeln!(out, "{reply}").and_then(|()| out.flush()).is_err() {
            break;
        }
    }
    Ok(())
}
