// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! How hard a capture is driven: the input level its maker recorded it at, and
//! the player's interface. A level that a file does not store is never guessed.
//! @see docs/audio.md
use serde_json::{Value, json};

/// What the engine assumes until the player enters an interface level.
pub const USUAL: f64 = 0.6;

/// The level at the interface's input that gives a full-scale signal.
#[derive(Clone, Copy, Debug)]
pub struct Interface {
    /// From 0 to 1, as presets and settings keep it.
    pub value: f64,
    /// The player entered it, so it is not an assumption.
    pub set: bool,
}
impl Default for Interface {
    fn default() -> Self {
        Self {
            value: USUAL,
            set: false,
        }
    }
}
fn tenth(v: f64) -> f64 {
    let rounded = (v * 10.0).round() / 10.0;
    if rounded == 0.0 { 0.0 } else { rounded }
}
pub fn dbu(value: f64) -> f64 {
    tenth(value * 120.0 - 60.0)
}
impl Interface {
    pub fn read(defaults: &Value) -> Self {
        defaults["settings"]["parameters"]["inputCalibrationLevel"]
            .as_f64()
            .map_or_else(Self::default, |value| Self { value, set: true })
    }
    pub fn describe(self) -> Value {
        let mut said = json!({"level_dbu": dbu(self.value), "set_by_player": self.set});
        if !self.set {
            said["note"] = json!(
                "Assumed. The player can enter the interface's own level in Settings, Audio."
            );
        }
        said
    }
    /// What Match original drive adds before a capture, in dB.
    pub fn change(self, recorded: f64) -> f64 {
        tenth(self.value * 120.0 - 60.0 - recorded)
    }
}
/// The stored level of a capture for an answer, or the word unknown.
pub fn recorded(level: Option<f64>) -> Value {
    level.map_or(json!("unknown"), |v| json!(tenth(v)))
}

/// Every NAM capture in the playing rig, from the engine's own state.
pub fn playing(control: &Value) -> Vec<Value> {
    let list = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let mut found = Vec::new();
    for row in list(&control["authoring"]) {
        let status = &row["status"];
        let setting = |id: &str| {
            list(&status["settings"])
                .iter()
                .find(|s| s["target"] == id)
                .and_then(|s| s["value"].as_f64())
        };
        let on = setting("calibrateInput") == Some(1.0);
        let interface = Interface {
            value: setting("inputCalibrationLevel").unwrap_or(USUAL),
            set: true,
        };
        let blocks = ["head", "left", "right", "tail"]
            .iter()
            .flat_map(|lane| list(&status["layout"][lane]))
            .filter(|b| b["insert"] != true && b["ir_image"].is_null());
        for block in blocks {
            let level = block["input_dbu"].as_f64();
            let mut entry = json!({"node": row["node"], "recorded_at_dbu": recorded(level), "match_original_drive": on});
            if let (Some(tone), Some(model)) =
                (block["tone_id"].as_u64(), block["model_id"].as_u64())
            {
                entry["gear"] = json!(format!("{tone}:{model}"));
            }
            if on {
                entry["change_db"] = json!(level.map_or(0.0, |v| interface.change(v)));
            }
            found.push(entry);
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_level_that_is_not_stored_stays_unknown() {
        let control = |on: f64, level: Value| {
            json!({"authoring":[{"node":"fx-1","status":{
                "settings":[{"target":"calibrateInput","value":on},{"target":"inputCalibrationLevel","value":0.585}],
                "layout":{"left":[{"id":"a","insert":false,"tone_id":1,"model_id":2,"input_dbu":level},
                    {"id":"b","insert":true},{"id":"c","insert":false,"ir_image":"stereo"}],"right":[]}}}]})
        };
        let on = playing(&control(1.0, json!(13.4)));
        assert_eq!(on.len(), 1);
        assert_eq!(on[0]["gear"], "1:2");
        assert_eq!(on[0]["recorded_at_dbu"], 13.4);
        assert_eq!(on[0]["change_db"], -3.2);
        let off = playing(&control(0.0, json!(13.4)));
        assert_eq!(off[0]["match_original_drive"], false);
        assert!(off[0]["change_db"].is_null());
        let unknown = playing(&control(1.0, Value::Null));
        assert_eq!(unknown[0]["recorded_at_dbu"], "unknown");
        assert_eq!(unknown[0]["change_db"], 0.0);
        assert!(playing(&Value::Null).is_empty());
    }
    #[test]
    fn an_interface_level_is_assumed_until_the_player_enters_one() {
        let none = Interface::read(&json!({"settings":{"parameters":{"calibrateInput":1}}}));
        assert_eq!(none.describe()["level_dbu"], 12.0);
        assert_eq!(none.describe()["set_by_player"], false);
        let own =
            Interface::read(&json!({"settings":{"parameters":{"inputCalibrationLevel":0.585}}}));
        assert_eq!(own.describe()["level_dbu"], 10.2);
        assert!(own.describe()["note"].is_null());
        assert_eq!(own.change(10.2), 0.0);
    }
}
