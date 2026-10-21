//! Tests of translation, against a small HTTP server on the loopback address.
use std::collections::BTreeMap;

use serde_json::json;
use tokio::net::TcpListener;

use super::*;
use crate::api::tests::{json_reply, serve, Reply};
use crate::models::{AuthType, BodyType, Execution, ResponseFormat, RuntimeAuth};

const LONG_SENTENCE: &str = "Đây là một câu tiếng Việt khá dài để thử giới hạn byte. ";

fn error_of(result: &RecognitionResult) -> (String, String) {
    let value = serde_json::to_value(result).unwrap();
    let error = &value["error"];
    (error["code"].as_str().unwrap_or("").to_string(), error["message"].as_str().unwrap_or("").to_string())
}

fn text_of(result: &RecognitionResult) -> (bool, String) {
    let value = serde_json::to_value(result).unwrap();
    (value["success"].as_bool().unwrap(), value["text"].as_str().unwrap().to_string())
}

fn request(text: &str, engine: Engine) -> Request {
    Request { job_id: "tr_1".into(), text: text.into(), target_lang: "vi".into(), engine, model_id: None }
}

async fn run(request: &Request, model: Option<&RuntimeModel>, base: &str) -> RecognitionResult {
    translate(request, model, base, &CancellationToken::new(), Duration::from_secs(10)).await
}

fn my_memory(text: &str) -> Reply {
    json_reply(json!({ "responseData": { "translatedText": text }, "responseStatus": 200, "quotaFinished": false }))
}

fn query(line: &str, name: &str) -> String {
    let url = Url::parse(&format!("http://x{}", line.split(' ').nth(1).unwrap())).unwrap();
    url.query_pairs().find(|(key, _)| key == name).map(|(_, value)| value.into_owned()).unwrap_or_default()
}

fn llm_model(url: &str, preset: &str, body: &str) -> RuntimeModel {
    RuntimeModel {
        url: url.into(),
        method: "POST".into(),
        headers: BTreeMap::new(),
        body: Some(body.into()),
        authorization: Some(RuntimeAuth { kind: AuthType::Bearer, header_name: "Authorization".into(), value: "fixture-token".into(), value_encoding: None }),
        content_type: Some("application/json".into()),
        response_path: None,
        request_body_type: BodyType::Template,
        multipart_fields: Vec::new(),
        response_format: ResponseFormat::Json,
        execution: Execution::Sync,
        secrets: Vec::new(),
        provider_preset: Some(preset.into()),
    }
}

// -- shared data and pure helpers ------------------------------------------------------------

#[test]
fn the_language_list_equals_the_shared_one() {
    let shared = include_str!("../../shared/translation.ts");
    let listed: Vec<(String, String)> = shared
        .lines()
        .filter_map(|line| {
            let rest = line.trim().strip_prefix("{ code: '")?;
            let (code, rest) = rest.split_once("', name: '")?;
            Some((code.to_string(), rest.split_once('\'')?.0.to_string()))
        })
        .collect();
    let ours: Vec<(String, String)> = LANGUAGES.iter().map(|(code, name)| (code.to_string(), name.to_string())).collect();
    assert_eq!(listed, ours);
    assert_eq!(MAX_TRANSLATE_TEXT_LENGTH, 20_000);
    assert!(shared.contains("MYMEMORY_MAX_SEGMENT_BYTES = 450"));
}

#[test]
fn segments_stay_within_the_byte_limit_and_keep_reading_order() {
    let text = LONG_SENTENCE.repeat(30);
    let text = text.trim();
    let segments = split_for_mymemory(text, 120);
    assert!(segments.len() > 5);
    assert!(segments.iter().all(|segment| segment.text.len() <= 120));
    let rebuilt: String = segments.iter().map(|segment| format!("{}{}", segment.text, segment.suffix)).collect();
    let squash = |value: &str| value.split_whitespace().collect::<Vec<_>>().join(" ");
    assert_eq!(squash(&rebuilt), squash(text));
}

#[test]
fn line_breaks_and_blank_lines_survive_segmentation() {
    let segment = |text: &str, suffix: &str| Segment { text: text.into(), suffix: suffix.into() };
    assert_eq!(
        split_for_mymemory("First line\n\nSecond line\r\nThird", 450),
        vec![segment("First line", "\n"), segment("", "\n"), segment("Second line", "\n"), segment("Third", "")]
    );
    assert_eq!(split_for_mymemory("A. B", 450), vec![segment("A. B", "")]);
}

/// Expected values come from running splitForMyMemory in shared/translation.ts on the same input.
#[test]
fn segmenting_gives_the_same_pieces_as_the_shared_code() {
    let cases: [(&str, usize, Vec<(&str, &str)>); 6] = [
        ("One. Two three. Four", 12, vec![("One.", " "), ("Two three.", " "), ("Four", "")]),
        (
            "Hello!  World?   Next… 終わり。次",
            12,
            vec![("Hello!", " "), ("World?", " "), ("Next…", " "), ("終わり。", " "), ("次", "")],
        ),
        ("  spaced   out.   text  ", 10, vec![("spaced   o", " "), ("ut. text", "")]),
        (
            "No terminators here at all but long enough",
            15,
            vec![("No terminators ", " "), ("here at all but", " "), (" long enough", "")],
        ),
        (
            "Line one. Line two.\n\nLine three",
            15,
            vec![("Line one.", " "), ("Line two.", "\n"), ("", "\n"), ("Line three", "")],
        ),
        ("A. B", 450, vec![("A. B", "")]),
    ];
    for (text, max, expected) in cases {
        let expected: Vec<Segment> = expected.into_iter().map(|(text, suffix)| Segment { text: text.into(), suffix: suffix.into() }).collect();
        assert_eq!(split_for_mymemory(text, max), expected, "{text:?}");
    }
}

#[test]
fn a_single_unbroken_run_is_split_on_code_points() {
    let text = "日本語".repeat(100);
    let segments = split_for_mymemory(&text, 60);
    assert!(segments.iter().all(|segment| segment.text.len() <= 60 && !segment.text.contains('\u{fffd}')));
    assert_eq!(segments.iter().map(|segment| segment.text.as_str()).collect::<String>(), text);
}

#[test]
fn the_mymemory_url_encodes_the_text_and_detects_the_source_language() {
    let url = mymemory_url(MYMEMORY, "a & b|c", "zh-CN").ok().unwrap();
    assert_eq!(url.origin().ascii_serialization(), "https://api.mymemory.translated.net");
    let pairs: Vec<(String, String)> = url.query_pairs().map(|(key, value)| (key.into_owned(), value.into_owned())).collect();
    assert_eq!(pairs, vec![("q".into(), "a & b|c".into()), ("langpair".into(), "Autodetect|zh-CN".into())]);
}

#[test]
fn mymemory_responses_map_success_quota_and_malformed_shapes() {
    let parse = |value: Value| parse_mymemory_response(&value).map_err(|error| error.code);
    assert_eq!(parse(json!({ "responseData": { "translatedText": "Xin chào" }, "responseStatus": 200, "quotaFinished": false })), Ok("Xin chào".into()));
    assert_eq!(parse(json!({ "responseData": { "translatedText": "x" }, "responseStatus": 200, "quotaFinished": true })), Err("LIMIT_EXCEEDED"));
    assert_eq!(parse(json!({ "responseData": { "translatedText": "x" }, "responseStatus": "429" })), Err("LIMIT_EXCEEDED"));
    assert_eq!(
        parse(json!({ "responseData": { "translatedText": "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY" }, "responseStatus": 200 })),
        Err("LIMIT_EXCEEDED")
    );
    assert_eq!(parse(json!({ "responseData": {}, "responseStatus": 500 })), Err("PROVIDER_ERROR"));
    assert_eq!(parse(json!({ "responseData": { "translatedText": "  " }, "responseStatus": 200 })), Err("RESPONSE_INVALID"));
    assert_eq!(parse(json!("nope")), Err("RESPONSE_INVALID"));
}

#[test]
fn only_general_llm_providers_can_translate() {
    for id in ["openai", "openrouter", "groq", "deepseek", "gemini", "anthropic"] {
        assert!(can_model_translate(Some(id)), "{id}");
    }
    for id in [Some("mistral"), Some("google-vision"), Some("ocr-space"), Some("json-base64"), None] {
        assert!(!can_model_translate(id), "{id:?}");
    }
}

#[test]
fn llm_requests_reuse_the_saved_model_name_and_treat_text_as_data() {
    let saved = r#"{"model":"gpt-4.1-mini","messages":[]}"#;
    let openai = build_llm_request(Some("openai"), Some(saved), "Hello", "Vietnamese").unwrap();
    let body: Value = serde_json::from_str(&openai.body).unwrap();
    assert_eq!(body["model"], "gpt-4.1-mini");
    assert_eq!(openai.response_path, "choices.0.message.content");
    let prompt = body["messages"][0]["content"].as_str().unwrap();
    assert!(prompt.contains("Vietnamese") && prompt.contains("<text>\nHello\n</text>"));
    assert!(!openai.body.contains("image_url"));

    let gemini = build_llm_request(Some("gemini"), Some(r#"{"contents":[]}"#), "Hi", "French").unwrap();
    let body: Value = serde_json::from_str(&gemini.body).unwrap();
    assert!(body["contents"][0]["parts"][0]["text"].as_str().unwrap().contains("French"));
    assert_eq!(gemini.response_path, "candidates.0.content.parts.*.text");

    let claude = build_llm_request(Some("anthropic"), Some(r#"{"model":"claude-x","max_tokens":1}"#), "Hi", "German").unwrap();
    let body: Value = serde_json::from_str(&claude.body).unwrap();
    assert_eq!(body["model"], "claude-x");
    assert_eq!(claude.response_path, "content.*.text");

    assert!(build_llm_request(Some("mistral"), Some(saved), "Hi", "German").is_none());
    assert!(build_llm_request(Some("openai"), Some("not json"), "Hi", "German").is_none());
    assert!(build_llm_request(Some("openai"), None, "Hi", "German").is_none());
}

#[test]
fn translation_requests_are_validated_like_the_shared_code() {
    let ok = |value: Value| validate_request(&value);
    let base = json!({ "jobId": "tr_123_4", "text": "Hello", "targetLang": "ja", "engine": "mymemory", "modelId": null });
    assert!(ok(base.clone()).is_ok());
    let with = |key: &str, value: Value| {
        let mut request = base.clone();
        request[key] = value;
        validate_request(&request).map(|_| ())
    };
    assert!(with("jobId", json!("ocr_123")).is_err());
    assert!(with("text", json!("   ")).is_err());
    assert!(with("text", json!("x".repeat(20_001))).is_err());
    assert!(with("text", json!("x".repeat(20_000))).is_ok());
    assert!(with("targetLang", json!("klingon")).is_err());
    assert!(with("engine", json!("google")).is_err());
    assert!(with("engine", json!("model")).is_err(), "a model engine needs a model ID");
    let model = json!({ "jobId": "tr_1", "text": "Hi", "targetLang": "vi", "engine": "model", "modelId": "model_abc" });
    assert_eq!(validate_request(&model).unwrap().model_id.as_deref(), Some("model_abc"));
    assert!(validate_request(&json!("text")).is_err());
}

// -- MyMemory against a server ------------------------------------------------------------------

#[tokio::test]
async fn mymemory_translates_segments_in_order_and_keeps_line_breaks() {
    let server = serve(|_, seen| my_memory(&format!("[{}]", query(&seen.line, "q")))).await;
    let result = run(&request("One\n\nTwo", Engine::MyMemory), None, &format!("{}/get", server.url)).await;
    assert_eq!(text_of(&result), (true, "[One]\n\n[Two]".to_string()));
    assert_eq!(server.count(), 2);
    assert_eq!(query(&server.request(0).line, "q"), "One");
    assert_eq!(query(&server.request(0).line, "langpair"), "Autodetect|vi");
    assert_eq!(query(&server.request(1).line, "q"), "Two");
}

#[tokio::test]
async fn mymemory_quota_exhaustion_is_reported_without_partial_text() {
    let server = serve(|_, _| {
        json_reply(json!({ "responseData": { "translatedText": "MYMEMORY WARNING: USED ALL" }, "responseStatus": 429, "quotaFinished": true }))
    })
    .await;
    let result = run(&request("Hello", Engine::MyMemory), None, &format!("{}/get", server.url)).await;
    assert_eq!(text_of(&result), (false, String::new()));
    assert_eq!(error_of(&result).0, "LIMIT_EXCEEDED");
}

#[tokio::test]
async fn network_failures_and_http_errors_become_safe_errors() {
    let free_port = TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap().port();
    let closed = format!("http://127.0.0.1:{free_port}/get");
    let (code, message) = error_of(&run(&request("Hello", Engine::MyMemory), None, &closed).await);
    assert_eq!(code, "NETWORK_ERROR");
    assert_eq!(message, "Translation request failed");
    assert!(!message.contains("127.0.0.1"));

    let server = serve(|_, _| Reply::Respond(502, vec![], b"Bad gateway".to_vec())).await;
    let result = run(&request("Hello", Engine::MyMemory), None, &format!("{}/get", server.url)).await;
    assert_eq!(error_of(&result), ("PROVIDER_ERROR".to_string(), "MyMemory returned HTTP 502".to_string()));
}

#[tokio::test]
async fn cancelling_between_segments_stops_further_requests() {
    let token = CancellationToken::new();
    let trigger = token.clone();
    let server = serve(move |_, _| {
        trigger.cancel();
        my_memory("done")
    })
    .await;
    let result = translate(&request("First\nSecond\nThird", Engine::MyMemory), None, &format!("{}/get", server.url), &token, Duration::from_secs(10)).await;
    assert_eq!(error_of(&result), ("CANCELLED".to_string(), "Translation cancelled".to_string()));
    assert_eq!(server.count(), 1);
}

#[tokio::test]
async fn the_timeout_stops_a_slow_provider() {
    let server = serve(|_, _| Reply::Stall).await;
    let result = translate(&request("Hello", Engine::MyMemory), None, &format!("{}/get", server.url), &CancellationToken::new(), Duration::from_millis(100)).await;
    assert_eq!(error_of(&result), ("TIMEOUT".to_string(), "Translation timed out after 100 ms".to_string()));
}

// -- translation with a model -------------------------------------------------------------------

#[tokio::test]
async fn the_model_engine_sends_a_text_only_request_with_the_saved_credentials() {
    let server = serve(|_, _| json_reply(json!({ "choices": [{ "message": { "content": "Xin chào" } }] }))).await;
    let model = llm_model(&format!("{}/v1/chat/completions", server.url), "openai", r#"{"model":"gpt-4.1-mini","messages":[]}"#);
    let result = run(&request("Hello", Engine::Model), Some(&model), MYMEMORY).await;
    assert_eq!(text_of(&result), (true, "Xin chào".to_string()));
    let sent = server.request(0);
    assert_eq!(sent.line, "POST /v1/chat/completions HTTP/1.1");
    assert_eq!(sent.header("authorization"), Some("Bearer fixture-token"));
    assert_eq!(sent.header("content-type"), Some("application/json"));
    let body: Value = serde_json::from_str(&sent.text()).unwrap();
    assert_eq!(body["model"], "gpt-4.1-mini");
    assert!(!sent.text().to_lowercase().contains("base64"));
}

#[tokio::test]
async fn the_model_engine_rejects_missing_and_non_translating_models_before_any_request() {
    let server = serve(|_, _| json_reply(json!({}))).await;
    let missing = run(&request("Hi", Engine::Model), None, MYMEMORY).await;
    assert_eq!(error_of(&missing).0, "NOT_FOUND");

    let ocr_only = llm_model(&server.url, "mistral", r#"{"model":"x"}"#);
    let result = run(&request("Hi", Engine::Model), Some(&ocr_only), MYMEMORY).await;
    assert_eq!(error_of(&result).0, "INVALID_REQUEST");
    assert_eq!(server.count(), 0);
}

#[tokio::test]
async fn a_model_error_or_an_empty_answer_is_reported_without_provider_text() {
    let server = serve(|_, _| Reply::Respond(401, vec![], b"PROVIDER-SECRET-ECHO".to_vec())).await;
    let model = llm_model(&server.url, "openai", r#"{"model":"m"}"#);
    let result = run(&request("Hello", Engine::Model), Some(&model), MYMEMORY).await;
    assert_eq!(error_of(&result), ("PROVIDER_ERROR".to_string(), "Translation provider returned HTTP 401".to_string()));
    assert!(!serde_json::to_string(&result).unwrap().contains("PROVIDER-SECRET-ECHO"));

    let server = serve(|_, _| json_reply(json!({ "choices": [] }))).await;
    let model = llm_model(&server.url, "openai", r#"{"model":"m"}"#);
    let result = run(&request("Hello", Engine::Model), Some(&model), MYMEMORY).await;
    assert_eq!(error_of(&result), ("RESPONSE_INVALID".to_string(), "Translation response did not contain text".to_string()));
}

#[tokio::test]
async fn gemini_and_claude_responses_are_read_from_their_own_paths() {
    let server = serve(|_, _| json_reply(json!({ "candidates": [{ "content": { "parts": [{ "text": "Bonjour" }, { "text": "le monde" }] } }] }))).await;
    let model = llm_model(&format!("{}/gemini", server.url), "gemini", r#"{"contents":[]}"#);
    assert_eq!(text_of(&run(&request("Hello world", Engine::Model), Some(&model), MYMEMORY).await), (true, "Bonjour\n\nle monde".to_string()));

    let server = serve(|_, _| json_reply(json!({ "content": [{ "type": "text", "text": "Hallo" }] }))).await;
    let model = llm_model(&server.url, "anthropic", r#"{"model":"m","max_tokens":1}"#);
    assert_eq!(text_of(&run(&request("Hello", Engine::Model), Some(&model), MYMEMORY).await), (true, "Hallo".to_string()));
}

