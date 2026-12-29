// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
use super::*;
use crate::device::Setup;
use std::sync::Arc;

fn fixture() -> Device {
    let setup = Setup {
        direct: Some(Arc::new(|method, path, body| {
            assert_eq!(method, "GET");
            assert!(body.is_none());
            let response = match path.strip_prefix("/api/v1/").unwrap() {
                "presets/set-list" => json!({"revision":"v1","entries":[
                    {"content":"a","entry":{"id":"one","preset":{"id":"a","kind":"rig"}}},
                    {"content":"b","entry":{"id":"two","preset":{"id":"b","kind":"rig"},"settings":{"scene":"lead"}}},
                    {"content":"a","entry":{"id":"three","preset":{"id":"a","kind":"rig"},"settings":{"scene":"missing"}}}
                ]}),
                "presets/set-list/rehearsal" => json!({"revision":"v1","entries":[
                    {"id":"three","status":"blocked","sound":["Missing scene"]},
                    {"id":"two","status":"prepared"},{"id":"one","status":"loads_on_recall"}
                ]}),
                "presets/rigs" => json!({"presets":[
                    {"revision":"a","native_instances":2,"lv2_instances":4},
                    {"revision":"b","native_instances":1,"lv2_instances":0}
                ]}),
                "presets/keep-ready" => json!({"revisions":["b"]}),
                "calibration" => json!({"entries":[
                    {"key":"scenes:a","lufs":-4,"offset_db":0},
                    {"key":"scenes:a","lufs":-30,"offset_db":5,"verified_rig":{"revision":"a","opening":true}},
                    {"key":"scenes:b#lead","lufs":-28,"offset_db":3,"verified_rig":{"revision":"b","scene":"lead"}}
                ]}),
                "boosts" => json!({"boosts":{"scenes:b":2,"scenes:b#lead":3}}),
                "midi/map" => json!({"input":"unit","channel":1,"entries":[]}),
                "midi/devices" => json!({"available":false,"inputs":[]}),
                "monitor" => {
                    json!({"audio":null,"host":{"memory_total_bytes":8192,"memory_used_bytes":2048}})
                }
                "media" => json!({"assets":[]}),
                "media/song-links" => {
                    json!({"links":[{"asset":null,"mix":{"mix":"missing"}},{"asset":"live"}]})
                }
                "media/sheets/links" => {
                    json!({"links":[{"available":false,"sheet":"missing"},{"available":true}]})
                }
                "models/local?all=true" => {
                    json!({"data":[{"id":"amp"},{"id":"spare"}],"next":"a".repeat(64)})
                }
                "models/local/removal?id=spare" => {
                    json!({"model":{"id":"spare","protected_by":[], "bytes":25},"blocked":null,"token":"private"})
                }
                "monitor/history" => json!({"records":[
                    {"recorded_at_ms":10,"readings":{"audio_age_ms":10,"scene_id":"lead","audio":{"input":[{"peak_dbfs":0}]}}},
                    {"recorded_at_ms":20,"readings":{"audio_age_ms":10,"scene_id":"lead","audio":{"input":[{"peak_dbfs":-6,"rms_dbfs":-52}],"output":[{"peak_dbfs":-4,"rms_dbfs":-18}]}}},
                    {"recorded_at_ms":30,"readings":{"audio_age_ms":10,"scene_id":"lead","audio":{"input":[{"peak_dbfs":-3,"rms_dbfs":-67}],"output":[{"peak_dbfs":-1,"rms_dbfs":-19}]}}},
                    {"recorded_at_ms":40,"readings":{"audio_age_ms":1010,"scene_id":"lead","audio":{"input":[{"peak_dbfs":0}]}}},
                    {"recorded_at_ms":50,"readings":{"audio_age_ms":10,"scene_id":"solo","audio":{"input":[{"peak_dbfs":-9}]}}}
                ]}),
                "models/local/removal?id=amp" => {
                    json!({"model":{"id":"amp","protected_by":["intro"]},"token":"private"})
                }
                _ => panic!("unexpected device read {path}"),
            };
            Ok((200, response.to_string()))
        })),
        ..Setup::default()
    };
    Device::connect(&setup).unwrap()
}

#[test]
fn repeated_entries_keep_distinct_issues_and_fallback() {
    let d = fixture();
    let r = run(&d, &json!({"action":"check","expected_revision":"v1"})).unwrap();
    assert_eq!(r["blocked"], 1);
    assert_eq!(r["loads_on_recall"], 1);
    assert_eq!(r["unmeasured"], 1);
    assert_eq!(r["entries"][0]["level"]["estimated_lufs"], -25.);
    assert_eq!(r["entries"][1]["change_lu"], 5.);
    assert_eq!(r["entries"][1]["check_level"], true);
    assert_eq!(r["entries"][2]["sound"][0], "Missing scene");
    assert_eq!(r["entries"][2]["fallback"]["id"], "two");
    assert_eq!(r["emergency_rig"]["revision"], "b");
    assert_eq!(r["bank"]["missing_from_bank"], json!(["a"]));
    assert_eq!(r["bank"]["all_prepared_now"], false);
    assert_eq!(r["bank"]["still_to_prepare"], json!(["a"]));
    assert_eq!(r["bank"]["prepared_playable_rigs"], 1);
    assert_eq!(r["bank"]["memory_available_bytes"], 6144);
    assert!(run(&d, &json!({"action":"check","expected_revision":"v0"})).is_err());
    assert!(run(&d, &json!({"action":"check","apply":true})).is_err());
}

#[test]
fn midi_proposals_require_unique_free_presses_from_enabled_sources() {
    let map = json!({"input":"unit","channel":1,"extra_inputs":[{"input":"other","channel":0}],
        "navigation":{"mute":{"controller":65}},"entries":[{"bindings":[{"controller":66}]}]});
    let devices = json!({"available":true,"inputs":[{"id":"unit"},{"id":"other"}]});
    let observed = json!({"observed":[
        {"input":"unit","channel":1,"controller":65,"value":127},
        {"input":"unit","channel":1,"controller":66,"value":127},
        {"input":"unit","channel":2,"controller":67,"value":127},
        {"input":"unit","channel":1,"controller":67,"value":0},
        {"input":"unit","channel":1,"controller":67,"value":127},
        {"input":"other","channel":2,"controller":67,"value":127},
        {"input":"other","channel":2,"controller":68,"value":127}
    ]});
    let r = set::switches(&map, &devices, &observed).unwrap();
    assert_eq!(list(&r, "proposed").len(), 2);
    assert_eq!(r["proposed"][0]["index"], 4);
    assert_eq!(r["proposed"][1]["index"], 6);
    assert_eq!(r["proposed"][1]["action"], "previous");
}

#[test]
fn silence_is_measured_only_during_silence_and_fresh_audio() {
    let mut m = json!({"audio_age_ms":10,"audio":{"input":[{"peak_dbfs":-10,"rms_dbfs":-60},{"peak_dbfs":-5,"rms_dbfs":-50}],"process_us_p95":3,"deadline_us":4}});
    let r = monitor::sample(&m, "silence");
    assert_eq!(r["input_headroom_db"], 5.);
    assert_eq!(r["input_noise_rms_dbfs"], -50.);
    assert_eq!(r["live_load"]["p95_percent"], 75.);
    assert!(monitor::sample(&m, "lead")["input_noise_rms_dbfs"].is_null());
    m["audio_age_ms"] = json!(1001);
    assert!(monitor::sample(&m, "silence")["input_headroom_db"].is_null());
    let r = run(&fixture(), &json!({"action":"soundcheck"})).unwrap();
    assert_eq!(list(&r, "steps").len(), 5);
    assert!(r["room_acoustics"].is_null());
}

#[test]
fn review_separates_counter_deltas_from_resets_and_observed_events() {
    let reading = |ms: u64, owner: &str, misses: u64| {
        json!({"recorded_at_ms":ms,"elapsed_ms":ms,"recorder_session":"m","audio_session":owner,
        "readings":{"scene_id":"clean","audio":{"deadline_misses":misses,"input":[{"clips":misses}]}}})
    };
    let history = json!({"records":[reading(100,"a",2),reading(200,"a",5),reading(300,"b",10)]});
    let mut args = json!({"events":[{"kind":"midi","at_ms":110,"detail":"CC 65"},{"kind":"adjustment","at_ms":400,"detail":"Solo down 2 dB"}],"keep":[1]});
    let r = monitor::review(&history, &args).unwrap();
    assert_eq!(r["timeline"][1]["preceding_sample"]["sample_ms"], 100);
    assert_eq!(r["timeline"][2]["since_previous_sample"]["late_blocks"], 3);
    assert_eq!(r["timeline"][2]["since_previous_sample"]["input_clips"], 3);
    assert_eq!(r["timeline"][3]["since_previous_sample"], json!({}));
    assert_eq!(r["selected_for_review"][0]["index"], 1);
    assert_eq!(r["saved"], false);
    args["keep"] = json!([0]);
    assert!(monitor::review(&history, &args).is_err());
}

#[test]
fn duplicate_renders_need_matching_format_and_model_preview_does_not_expose_removal_token() {
    let item = |id: &str, rate: u64| json!({"id":id,"source":{"sha256":"same"},"renders":[{"sha256":"raw","rate":rate,"channels":1}]});
    let r = duplicates(&[item("a", 48000), item("b", 44100), item("c", 48000)]);
    assert_eq!(r["same_source"][0], json!(["a", "b", "c"]));
    assert_eq!(r["same_render"][0][1]["asset"], "c");
    let d = fixture();
    let r = run(&d, &json!({"action":"maintenance","model":"amp"})).unwrap();
    assert_eq!(r["model"]["unused_candidate"], false);
    assert!(!r.to_string().contains("private"));
    assert!(run(&d, &json!({"action":"maintenance","model":"amp&extra"})).is_err());
}

#[test]
fn soundcheck_uses_only_the_selected_phrase_grouped_by_scene() {
    let d = fixture();
    let mut args = json!({"action":"soundcheck","step":"silence","from_ms":20,"to_ms":50});
    let report = run(&d, &args).unwrap();
    let rows = list(&report["interval"], "scenes");
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0]["samples"], 2);
    assert_eq!(rows[0]["input_headroom_db"], 3.0);
    assert_eq!(rows[0]["output_headroom_db"], 1.0);
    assert_eq!(rows[0]["output_max_rms_dbfs"], -18.0);
    assert_eq!(rows[0]["input_noise_max_rms_dbfs"], -52.0);
    assert_eq!(report["interval"]["stale_samples"], 1);
    args["step"] = json!("lead");
    assert!(run(&d, &args).unwrap()["interval"]["scenes"][0]["input_noise_max_rms_dbfs"].is_null());
    args["to_ms"] = json!(15);
    assert!(run(&d, &args).is_err());
}

#[test]
fn device_review_distinguishes_cue_from_live_sound_and_keeps_adjustments_by_id() {
    let reading = |ms: u64, scene: &str, midi: u64, level: i32, state: &str| {
        json!({"recorded_at_ms":ms,"elapsed_ms":ms,"recorder_session":"r","audio_session":"a",
        "readings":{"preset":{"id":"v1","kind":"rig"},"scene_id":scene},
        "rehearsal":{"track":"song","state":state,"frame":ms*48,"rate":48000,"notice":false,
        "level_db":level,"midi_sequence":midi,"last_midi_ok":false,"underruns":0,
        "planned":{"timeline_revision":4,"at_ms":0,"preset_revision":"v1","scene":"lead","rest":false}}})
    };
    let mut restart = reading(400, "lead", 8, -12, "playing");
    restart["recorder_session"] = json!("another");
    let history = json!({"records":[reading(100,"lead",2,-6,"playing"),reading(200,"clean",5,-3,"playing"),
        reading(300,"clean",5,-3,"interrupted"),restart]});
    let report = monitor::review(&history, &json!({"keep_recorded":["r/200"]})).unwrap();
    let events = list(&report, "timeline");
    let kind = |k: &str| events.iter().filter(|e| e["kind"] == k).count();
    assert_eq!(kind("cue"), 2);
    assert_eq!(kind("possible_override"), 1);
    assert_eq!(kind("interruption"), 1);
    assert_eq!(kind("midi"), 1);
    let midi = events.iter().find(|e| e["kind"] == "midi").unwrap();
    assert_eq!(midi["detail"]["actions"], 3);
    assert_eq!(midi["detail"]["last_ok"], false);
    assert_eq!(midi["frame"], 9600);
    assert_eq!(kind("adjustment"), 1);
    assert_eq!(report["selected_for_review"][0]["detail"]["backing_db"], -3);
    assert_eq!(report["saved"], false);
    assert!(monitor::review(&history, &json!({"keep_recorded":["r/200"],"from_ms":200})).is_err());
    assert!(monitor::review(&history, &json!({"keep_recorded":["r/200","r/200"]})).is_err());
}

#[test]
fn maintenance_checks_links_and_pages_model_previews_without_destructive_capabilities() {
    let d = fixture();
    let report = run(&d, &json!({"action":"maintenance","scan_models":true})).unwrap();
    assert_eq!(list(&report, "broken_mix_links").len(), 1);
    assert_eq!(list(&report, "broken_sheet_links").len(), 1);
    assert_eq!(
        report["model_scan"]["checked"][0]["unused_candidate"],
        false
    );
    assert_eq!(report["model_scan"]["checked"][1]["unused_candidate"], true);
    assert_eq!(report["model_scan"]["next"], "a".repeat(64));
    assert!(!report.to_string().contains("private"));
    assert!(
        run(
            &d,
            &json!({"action":"maintenance","scan_models":true,"after":"a&b"})
        )
        .is_err()
    );
    assert!(
        run(
            &d,
            &json!({"action":"maintenance","scan_models":true,"model":"amp"})
        )
        .is_err()
    );
}
