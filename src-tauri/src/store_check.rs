//! Checks what the page asks to save in `settings.json` and `history.json`, with the same rules as
//! `shared/settings.ts` and `shared/history.ts`. The page already normalises what it writes; this is the
//! check on the Rust side, so a compromised or buggy page cannot store arbitrary data on disk.
use serde_json::{Map, Value};

/// The largest legitimate store: 50 history entries of 200 000 characters, up to 4 bytes each, plus the JSON around them.
const MAX_STORE_BYTES: usize = 48 * 1024 * 1024;
const MAX_HISTORY_LIMIT: i64 = 50;
const MAX_HISTORY_TEXT_LENGTH: usize = 200_000;
const MAX_OCR_LANGUAGES: usize = 3;
const OCR_LANGUAGES: [&str; 9] = ["eng", "vie", "chi", "jpn", "kor", "rus", "deu", "fra", "spa"];
const INVALID: &str = "The data is not valid";

pub fn validate(name: &str, value: &Value) -> Result<(), String> {
    if serde_json::to_vec(value).map_or(true, |bytes| bytes.len() > MAX_STORE_BYTES) {
        return Err(INVALID.into());
    }
    match name {
        "settings" => settings(value),
        "history" => history(value),
        _ => Err("Unknown store".into()),
    }
}

fn is_id(value: &str, prefix: &str) -> bool {
    value
        .strip_prefix(prefix)
        .is_some_and(|rest| (1..=100).contains(&rest.len()) && rest.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'))
}

fn settings(value: &Value) -> Result<(), String> {
    let Value::Object(map) = value else { return Err(INVALID.into()) };
    for (key, entry) in map {
        let ok = match key.as_str() {
            "ocrQuality" => matches!(entry.as_str(), Some("fast" | "best")),
            "theme" => matches!(entry.as_str(), Some("light" | "dark" | "auto")),
            "translateEngine" => matches!(entry.as_str(), Some("mymemory" | "model")),
            "closeAfterCopy" | "startWithSystem" | "autoCleanup" | "historyEnabled" => entry.is_boolean(),
            "translateTargetLanguage" => entry.as_str().is_some_and(crate::translate::is_language),
            "translateModelId" => entry.as_str().is_some_and(|id| id.is_empty() || is_id(id, "model_")),
            "historyLimit" => entry.as_i64().is_some_and(|limit| (1..=MAX_HISTORY_LIMIT).contains(&limit)),
            "ocrLanguages" => ocr_languages(entry),
            "captureHotkey" => entry.as_str().is_some_and(is_hotkey),
            _ => false,
        };
        if !ok {
            return Err(INVALID.into());
        }
    }
    Ok(())
}

fn ocr_languages(value: &Value) -> bool {
    let Some(list) = value.as_array() else { return false };
    if list.is_empty() || list.len() > MAX_OCR_LANGUAGES {
        return false;
    }
    let mut seen: Vec<&str> = Vec::new();
    for item in list {
        match item.as_str() {
            Some(code) if OCR_LANGUAGES.contains(&code) && !seen.contains(&code) => seen.push(code),
            _ => return false,
        }
    }
    true
}

/// Empty (disabled) or modifier keys joined to one key, like `CommandOrControl+Alt+Shift+C`.
fn is_hotkey(value: &str) -> bool {
    value.is_empty()
        || (value.len() <= 60
            && value.contains('+')
            && value.split('+').all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric())))
}

fn history(value: &Value) -> Result<(), String> {
    let Value::Array(entries) = value else { return Err(INVALID.into()) };
    if entries.len() > MAX_HISTORY_LIMIT as usize {
        return Err(INVALID.into());
    }
    let mut ids: Vec<&str> = Vec::new();
    for entry in entries {
        let Value::Object(map) = entry else { return Err(INVALID.into()) };
        if !entry_ok(map, &mut ids) {
            return Err(INVALID.into());
        }
    }
    Ok(())
}

fn entry_ok<'a>(map: &'a Map<String, Value>, ids: &mut Vec<&'a str>) -> bool {
    let id = map.get("id").and_then(Value::as_str);
    let text = map.get("text").and_then(Value::as_str);
    let created = map.get("createdAt").and_then(Value::as_f64);
    let (Some(id), Some(text), Some(created)) = (id, text, created) else { return false };
    if map.len() != 3
        || !is_id(id, "hist_")
        || ids.contains(&id)
        || text.trim().is_empty()
        || text.chars().count() > MAX_HISTORY_TEXT_LENGTH
        || !created.is_finite()
    {
        return false;
    }
    ids.push(id);
    true
}
