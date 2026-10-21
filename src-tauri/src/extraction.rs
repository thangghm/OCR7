//! Finds the recognized text in a provider's JSON response. A port of shared/responseExtraction.ts,
//! which the Electron build uses, with the same paths, shapes and messages.
use serde_json::Value;

const NO_PATH_RESULT: &str = "Configured response path was not found or was empty";
const NO_TEXT: &str = "API response did not contain recognizable OCR text";

/// The value at a dot path (`result.lines.0.text`, `pages.*.markdown`). None when the path is not
/// there; `Some(Null)` when the path leads to a JSON null.
pub fn read_response_path(data: &Value, path: &str) -> Option<Value> {
    let parts: Vec<&str> = path.split('.').collect();
    read_path(data, &parts)
}

fn read_path(data: &Value, parts: &[&str]) -> Option<Value> {
    let Some((part, remaining)) = parts.split_first() else { return Some(data.clone()) };
    if data.is_null() {
        return None;
    }
    if *part == "*" {
        let values: Vec<Value> = data.as_array()?.iter().filter_map(|item| read_path(item, remaining)).collect();
        return if values.is_empty() { None } else { Some(Value::Array(values)) };
    }
    if !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()) {
        let index: usize = part.parse().ok()?;
        return read_path(data.as_array()?.get(index)?, remaining);
    }
    read_path(data.as_object()?.get(*part)?, remaining)
}

/// JavaScript's String(number): whole numbers print without a fraction.
fn number_text(number: &serde_json::Number) -> String {
    match number.as_f64() {
        Some(value) if value.fract() == 0.0 && value.abs() < 1e21 => format!("{}", value as i128),
        _ => number.to_string(),
    }
}

fn stringify(value: &Value) -> String {
    match value {
        Value::Array(items) => items.iter().map(stringify).filter(|text| !text.is_empty()).collect::<Vec<_>>().join("\n\n"),
        Value::String(text) => text.clone(),
        Value::Null => String::new(),
        Value::Number(number) => number_text(number),
        Value::Bool(flag) => flag.to_string(),
        Value::Object(_) => serde_json::to_string_pretty(value).unwrap_or_default(),
    }
}

/// The first of `names` that holds a string.
fn first_string<'a>(object: &'a serde_json::Map<String, Value>, names: &[&str]) -> Option<&'a str> {
    names.iter().find_map(|name| object.get(*name).and_then(Value::as_str))
}

fn join_non_empty(texts: impl Iterator<Item = String>, separator: &str) -> String {
    texts.filter(|text| !text.is_empty()).collect::<Vec<_>>().join(separator)
}

fn automatic_text(data: &Value) -> String {
    match data {
        Value::String(text) => return text.clone(),
        Value::Array(items) => {
            return join_non_empty(
                items.iter().map(|item| match item {
                    Value::String(text) => text.clone(),
                    Value::Object(object) => first_string(object, &["text", "content", "markdown"]).unwrap_or("").to_string(),
                    _ => String::new(),
                }),
                "\n",
            );
        }
        Value::Object(_) => {}
        _ => return String::new(),
    }
    let Some(object) = data.as_object() else { return String::new() };

    if let Some(pages) = object.get("pages").and_then(Value::as_array) {
        let text = join_non_empty(
            pages.iter().map(|page| {
                page.as_object().and_then(|item| first_string(item, &["markdown", "text", "content"])).unwrap_or("").to_string()
            }),
            "\n\n---\n\n",
        );
        if !text.is_empty() {
            return text;
        }
    }
    if let Some(choice) = object.get("choices").and_then(Value::as_array).and_then(|choices| choices.first()).and_then(Value::as_object) {
        if let Some(text) = choice.get("text").and_then(Value::as_str) {
            return text.to_string();
        }
        if let Some(content) = choice.get("message").and_then(Value::as_object).and_then(|message| message.get("content")).and_then(Value::as_str) {
            return content.to_string();
        }
    }
    if let Some(parts) = object
        .get("candidates")
        .and_then(Value::as_array)
        .and_then(|candidates| candidates.first())
        .and_then(Value::as_object)
        .and_then(|candidate| candidate.get("content"))
        .and_then(Value::as_object)
        .and_then(|content| content.get("parts"))
        .and_then(Value::as_array)
    {
        let text = join_non_empty(
            parts.iter().map(|part| part.as_object().and_then(|item| item.get("text")).and_then(Value::as_str).unwrap_or("").to_string()),
            "\n",
        );
        if !text.is_empty() {
            return text;
        }
    }
    if let Some(items) = object.get("content").and_then(Value::as_array) {
        let text = join_non_empty(
            items.iter().map(|item| item.as_object().and_then(|entry| entry.get("text")).and_then(Value::as_str).unwrap_or("").to_string()),
            "\n",
        );
        if !text.is_empty() {
            return text;
        }
    }
    for field in ["text", "content", "result", "output", "extracted_text", "ocr_text", "markdown"] {
        if let Some(text) = object.get(field).and_then(Value::as_str) {
            if !text.trim().is_empty() {
                return text.to_string();
            }
        }
    }
    for field in ["data", "response"] {
        if let Some(nested) = object.get(field) {
            let text = automatic_text(nested);
            if !text.is_empty() {
                return text;
            }
        }
    }
    String::new()
}

/// The text of a JSON response, or the message of a RESPONSE_INVALID failure.
pub fn extract_ocr_text(data: &Value, response_path: Option<&str>) -> Result<String, String> {
    if let Some(path) = response_path.filter(|path| !path.is_empty()) {
        let text = read_response_path(data, path).map(|value| stringify(&value).trim().to_string()).unwrap_or_default();
        return if text.is_empty() { Err(NO_PATH_RESULT.into()) } else { Ok(text) };
    }
    let text = automatic_text(data).trim().to_string();
    if text.is_empty() { Err(NO_TEXT.into()) } else { Ok(text) }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn the_shared_response_fixtures_give_the_same_text() {
        let cases = [
            (json!({ "text": "Xin chào" }), None, "Xin chào"),
            (json!({ "result": { "lines": [{ "text": "Một" }] } }), Some("result.lines.0.text"), "Một"),
            (json!({ "pages": [{ "markdown": "Một" }, { "markdown": "Hai" }] }), Some("pages.*.markdown"), "Một\n\nHai"),
            (json!({ "pages": [{ "markdown": "Một" }, { "markdown": "Hai" }] }), None, "Một\n\n---\n\nHai"),
            (json!({ "choices": [{ "message": { "content": "Nội dung" } }] }), None, "Nội dung"),
            (json!({ "pages": [{ "text": "Một" }, { "text": "Hai" }] }), Some("pages.*.text"), "Một\n\nHai"),
            (json!({ "candidates": [{ "content": { "parts": [{ "text": "Một" }, { "text": "Hai" }] } }] }), None, "Một\nHai"),
            (json!({ "response": { "extracted_text": "Nội dung" } }), None, "Nội dung"),
            (json!({ "choices": [{ "text": "Completion" }] }), None, "Completion"),
            (json!({ "content": [{ "type": "text", "text": "Content array" }] }), None, "Content array"),
            (json!(["one", { "text": "two" }, 3]), None, "one\ntwo"),
            (json!({ "data": { "result": "nested" } }), None, "nested"),
        ];
        for (data, path, expected) in cases {
            assert_eq!(extract_ocr_text(&data, path), Ok(expected.to_string()), "{data}");
        }
    }

    #[test]
    fn a_configured_path_that_is_missing_or_empty_is_a_failure() {
        for data in [json!({ "result": {} }), json!({ "result": { "text": "   " } }), json!({ "result": { "text": null } })] {
            assert_eq!(extract_ocr_text(&data, Some("result.text")), Err(NO_PATH_RESULT.to_string()));
        }
    }

    #[test]
    fn unrecognized_json_is_not_returned_as_text() {
        assert_eq!(extract_ocr_text(&json!({ "status": "ok", "usage": { "tokens": 12 } }), None), Err(NO_TEXT.to_string()));
        assert_eq!(extract_ocr_text(&json!(42), None), Err(NO_TEXT.to_string()));
    }

    #[test]
    fn non_text_values_at_a_path_are_written_the_way_javascript_does() {
        assert_eq!(extract_ocr_text(&json!({ "n": 12, "f": 1.5, "b": true }), Some("n")), Ok("12".into()));
        assert_eq!(extract_ocr_text(&json!({ "f": 1.5 }), Some("f")), Ok("1.5".into()));
        assert_eq!(extract_ocr_text(&serde_json::from_str("{\"w\": 3.0}").unwrap(), Some("w")), Ok("3".into()));
        assert_eq!(extract_ocr_text(&json!({ "b": true }), Some("b")), Ok("true".into()));
        assert_eq!(extract_ocr_text(&json!({ "o": { "a": 1 } }), Some("o")), Ok("{\n  \"a\": 1\n}".into()));
    }

    #[test]
    fn paths_follow_arrays_by_index_and_wildcard_only() {
        let data = json!({ "a": [{ "b": "x" }, { "c": "y" }, { "b": "z" }], "obj": { "0": "key" } });
        assert_eq!(read_response_path(&data, "a.0.b"), Some(json!("x")));
        assert_eq!(read_response_path(&data, "a.*.b"), Some(json!(["x", "z"])));
        assert_eq!(read_response_path(&data, "a.5.b"), None);
        assert_eq!(read_response_path(&data, "a.*.q"), None);
        // As in the shared code, an all-digit step is an array index, never an object key.
        assert_eq!(read_response_path(&data, "obj.0"), None);
        assert_eq!(read_response_path(&data, "missing.deeper"), None);
        assert_eq!(read_response_path(&json!({ "n": null }), "n"), Some(Value::Null));
        assert_eq!(read_response_path(&json!({ "n": null }), "n.x"), None);
    }
}
