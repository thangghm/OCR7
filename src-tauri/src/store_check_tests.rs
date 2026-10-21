use serde_json::{json, Value};

use crate::store_check::validate;

fn defaults() -> Value {
    json!({
        "ocrQuality": "fast", "closeAfterCopy": false, "startWithSystem": false,
        "translateTargetLanguage": "vi", "translateEngine": "mymemory", "translateModelId": "",
        "autoCleanup": false, "theme": "auto", "historyEnabled": false, "historyLimit": 10,
        "ocrLanguages": ["eng"], "captureHotkey": "CommandOrControl+Alt+Shift+C"
    })
}

#[test]
fn accepts_the_default_settings_and_a_partial_object() {
    assert!(validate("settings", &defaults()).is_ok());
    assert!(validate("settings", &json!({ "theme": "dark" })).is_ok());
    assert!(validate("settings", &json!({ "captureHotkey": "", "translateModelId": "model_abc-1" })).is_ok());
}

#[test]
fn rejects_unknown_keys_and_wrong_types() {
    for bad in [
        json!({ "extra": true }),
        json!({ "theme": "blue" }),
        json!({ "ocrQuality": 1 }),
        json!({ "historyLimit": 0 }),
        json!({ "historyLimit": 51 }),
        json!({ "historyLimit": 2.5 }),
        json!({ "startWithSystem": "yes" }),
        json!({ "translateTargetLanguage": "xx" }),
        json!({ "translateModelId": "../x" }),
        json!({ "ocrLanguages": [] }),
        json!({ "ocrLanguages": ["eng", "eng"] }),
        json!({ "ocrLanguages": ["eng", "vie", "chi", "jpn"] }),
        json!({ "ocrLanguages": ["xyz"] }),
        json!({ "captureHotkey": "C" }),
        json!({ "captureHotkey": "Ctrl+;" }),
        json!([]),
        Value::Null,
    ] {
        assert!(validate("settings", &bad).is_err(), "{bad}");
    }
}

fn entry(id: &str, text: &str) -> Value {
    json!({ "id": id, "text": text, "createdAt": 1_700_000_000_000_i64 })
}

#[test]
fn history_accepts_valid_entries_and_rejects_the_rest() {
    assert!(validate("history", &json!([])).is_ok());
    assert!(validate("history", &json!([entry("hist_a", "hello"), entry("hist_b", "world")])).is_ok());
    for bad in [
        json!({}),
        json!([entry("hist_a", "x"), entry("hist_a", "y")]),
        json!([entry("a", "x")]),
        json!([entry("hist_a", "   ")]),
        json!([entry("hist_a", &"x".repeat(200_001))]),
        json!([{ "id": "hist_a", "text": "x", "createdAt": 1, "extra": 1 }]),
        json!([{ "id": "hist_a", "text": "x" }]),
        Value::Array((0..51).map(|n| entry(&format!("hist_{n}"), "x")).collect()),
    ] {
        assert!(validate("history", &bad).is_err());
    }
}

#[test]
fn rejects_unknown_stores_and_keeps_a_full_history_of_wide_text() {
    assert!(validate("models", &json!([])).is_err());
    // The most the rules allow: 50 entries of 200 000 three-byte characters.
    let full = Value::Array((0..50).map(|n| entry(&format!("hist_{n}"), &"字".repeat(200_000))).collect());
    assert!(validate("history", &full).is_ok());
}
