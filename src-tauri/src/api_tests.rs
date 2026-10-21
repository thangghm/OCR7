//! Tests of the API request engine, against a small HTTP server on the loopback address.
use std::collections::BTreeMap;
use std::sync::Arc;

use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use super::*;
use crate::models::{MultipartField, RuntimeAuth};

const PNG_BASE64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

fn png() -> String {
    format!("data:image/png;base64,{PNG_BASE64}")
}

fn model(url: &str) -> RuntimeModel {
    RuntimeModel {
        url: url.into(),
        method: "POST".into(),
        headers: BTreeMap::new(),
        body: Some(r#"{"image":"{{file}}"}"#.into()),
        authorization: None,
        content_type: Some("application/json".into()),
        response_path: None,
        request_body_type: BodyType::Template,
        multipart_fields: Vec::new(),
        response_format: ResponseFormat::Json,
        execution: Execution::Sync,
        secrets: Vec::new(),
        provider_preset: None,
    }
}

fn secret(id: &str, encoding: SecretEncoding, value: &str) -> RuntimeSecret {
    RuntimeSecret { id: id.into(), encoding, value: value.into() }
}

fn bearer(value: &str) -> Option<RuntimeAuth> {
    Some(RuntimeAuth { kind: AuthType::Bearer, header_name: "Authorization".into(), value: value.into(), value_encoding: None })
}

// -- a small HTTP server on the loopback address -----------------------------------------------

#[derive(Clone)]
pub(crate) struct Seen {
    pub(crate) line: String,
    pub(crate) headers: Vec<(String, String)>,
    pub(crate) body: Vec<u8>,
}

impl Seen {
    pub(crate) fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str())
    }
    pub(crate) fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }
}

pub(crate) enum Reply {
    Respond(u16, Vec<(&'static str, String)>, Vec<u8>),
    /// Accepts the request and never answers.
    Stall,
    /// Promises a body of this many bytes and sends none.
    DeclareLength(usize),
    /// Sends this many megabytes without declaring a length.
    Flood(usize),
}

pub(crate) fn json_reply(value: Value) -> Reply {
    Reply::Respond(200, vec![("Content-Type", "application/json".into())], value.to_string().into_bytes())
}

pub(crate) struct Server {
    pub(crate) url: String,
    seen: Arc<Mutex<Vec<Seen>>>,
}

impl Server {
    pub(crate) fn count(&self) -> usize {
        self.seen.lock().unwrap().len()
    }
    pub(crate) fn request(&self, index: usize) -> Seen {
        self.seen.lock().unwrap()[index].clone()
    }
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|window| window == needle)
}

pub(crate) async fn serve(handler: impl Fn(usize, &Seen) -> Reply + Send + Sync + 'static) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    let seen: Arc<Mutex<Vec<Seen>>> = Arc::new(Mutex::new(Vec::new()));
    let handler = Arc::new(handler);
    let log = seen.clone();
    tokio::spawn(async move {
        loop {
            let Ok((mut stream, _)) = listener.accept().await else { break };
            let handler = handler.clone();
            let log = log.clone();
            tokio::spawn(async move {
                let mut buffer = Vec::new();
                let mut chunk = [0u8; 8192];
                let header_end = loop {
                    let read = match stream.read(&mut chunk).await {
                        Ok(0) | Err(_) => return,
                        Ok(read) => read,
                    };
                    buffer.extend_from_slice(&chunk[..read]);
                    if let Some(position) = find(&buffer, b"\r\n\r\n") {
                        break position + 4;
                    }
                };
                let head = String::from_utf8_lossy(&buffer[..header_end]).into_owned();
                let mut lines = head.split("\r\n");
                let line = lines.next().unwrap_or("").to_string();
                let headers: Vec<(String, String)> = lines
                    .filter_map(|text| text.split_once(": ").map(|(key, value)| (key.to_lowercase(), value.to_string())))
                    .collect();
                let length = headers
                    .iter()
                    .find(|(key, _)| key == "content-length")
                    .and_then(|(_, value)| value.parse::<usize>().ok())
                    .unwrap_or(0);
                while buffer.len() < header_end + length {
                    match stream.read(&mut chunk).await {
                        Ok(0) | Err(_) => break,
                        Ok(read) => buffer.extend_from_slice(&chunk[..read]),
                    }
                }
                let body = buffer[header_end..buffer.len().min(header_end + length)].to_vec();
                let request = Seen { line, headers, body };
                let index = log.lock().unwrap().len();
                let reply = handler(index, &request);
                log.lock().unwrap().push(request);
                match reply {
                    Reply::Respond(status, headers, body) => {
                        let mut head = format!("HTTP/1.1 {status} Status\r\nContent-Length: {}\r\nConnection: close\r\n", body.len());
                        for (name, value) in headers {
                            head.push_str(&format!("{name}: {value}\r\n"));
                        }
                        head.push_str("\r\n");
                        let _ = stream.write_all(head.as_bytes()).await;
                        let _ = stream.write_all(&body).await;
                    }
                    Reply::Stall => tokio::time::sleep(Duration::from_secs(30)).await,
                    Reply::DeclareLength(length) => {
                        let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n");
                        let _ = stream.write_all(head.as_bytes()).await;
                        tokio::time::sleep(Duration::from_secs(5)).await;
                    }
                    Reply::Flood(megabytes) => {
                        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n").await;
                        let block = vec![b'a'; 1024 * 1024];
                        for _ in 0..megabytes {
                            if stream.write_all(&block).await.is_err() {
                                break;
                            }
                        }
                    }
                }
            });
        }
    });
    Server { url, seen }
}

async fn call(model: &RuntimeModel) -> RecognitionResult {
    recognize(model, &png(), &CancellationToken::new(), Duration::from_secs(10)).await
}

fn error_of(result: &RecognitionResult) -> (&'static str, String) {
    let error = result.error.as_ref().expect("an error");
    (error.code, error.message.clone())
}

// -- pure helpers -----------------------------------------------------------------------------

#[test]
fn authorization_headers_match_the_shared_cases() {
    assert_eq!(authorization_value(AuthType::Bearer, "fixture-token", None), "Bearer fixture-token");
    assert_eq!(authorization_value(AuthType::ApiKey, "fixture-key", None), "fixture-key");
    let expected = format!("Basic {}", STANDARD.encode("demo:päss".as_bytes()));
    assert_eq!(authorization_value(AuthType::Basic, "demo:päss", Some(BasicEncoding::Raw)), expected);
    assert_eq!(authorization_value(AuthType::Basic, "ZGVtbzpwYXNzd29yZA==", Some(BasicEncoding::Base64)), "Basic ZGVtbzpwYXNzd29yZA==");
    // Values saved before encoding metadata existed: plain text is encoded, base64 is kept.
    assert_eq!(authorization_value(AuthType::Basic, "demo:password", None), "Basic ZGVtbzpwYXNzd29yZA==");
    assert_eq!(authorization_value(AuthType::Basic, "ZGVtbzpwYXNzd29yZA==", None), "Basic ZGVtbzpwYXNzd29yZA==");
}

#[test]
fn named_secrets_are_filled_with_their_encoding() {
    let secrets = [
        secret("RAW", SecretEncoding::Raw, "raw-value"),
        secret("TOKEN", SecretEncoding::Bearer, "token-value"),
        secret("LOGIN", SecretEncoding::Basic, "demo:pass"),
        secret("EMPTY", SecretEncoding::Raw, ""),
    ];
    let text = "k={{secret.RAW}}&t={{secret.TOKEN}}&l={{secret.LOGIN}}";
    assert_eq!(resolve_secrets(text, &secrets).ok().as_deref(), Some("k=raw-value&t=Bearer token-value&l=Basic ZGVtbzpwYXNz"));
    assert_eq!(resolve_secrets("no secrets {{file}}", &secrets).ok().as_deref(), Some("no secrets {{file}}"));
    for missing in ["{{secret.EMPTY}}", "{{secret.NOPE}}"] {
        let error = resolve_secrets(missing, &secrets).err().unwrap();
        assert_eq!(error.code, "INVALID_REQUEST");
        assert!(error.message.ends_with("has no value"));
    }
}

#[test]
fn image_placeholders_are_replaced_in_any_letter_case() {
    let image = Image::parse(&png()).ok().unwrap();
    let body = r#"{"a":"{{file}}","b":"{{IMG}}","c":"{{FiLe}}","d":"{{base64}}","e":"{{BASE64}}","m":"{{mime}}"}"#;
    let value: Value = serde_json::from_str(&replace_image_placeholders(body, &image)).unwrap();
    assert_eq!(value["a"], png());
    assert_eq!(value["b"], png());
    assert_eq!(value["c"], png());
    assert_eq!(value["d"], PNG_BASE64);
    assert_eq!(value["e"], PNG_BASE64);
    assert_eq!(value["m"], "image/png");
    let webp = Image::parse("data:image/webp;base64,UklGRg==").ok().unwrap();
    let replaced = replace_image_placeholders(r#"{"image":"{{FiLe}}","bytes":"{{BASE64}}"}"#, &webp);
    let value: Value = serde_json::from_str(&replaced).unwrap();
    assert_eq!(value, json!({ "image": "data:image/webp;base64,UklGRg==", "bytes": "UklGRg==" }));
}

#[test]
fn image_data_urls_are_parsed_like_the_shared_code() {
    assert!(Image::parse("data:IMAGE/PNG;BASE64,QUJD").is_ok_and(|image| image.mime == "image/png"));
    assert!(Image::parse("data:image/png;base64,QU\r\nJD").is_ok_and(|image| image.base64 == "QUJD"));
    for bad in [
        "",
        "data:text/plain;base64,QUJD",
        "data:image/png,QUJD",
        "data:image/;base64,QUJD",
        "data:image/png;base64,",
        "data:image/png;base64,QU JD",
    ] {
        assert!(Image::parse(bad).is_err(), "{bad}");
    }
    assert_eq!(Image::parse("data:image/png;base64,QUJD").ok().unwrap().decoded_len(), 3);
    assert_eq!(Image::parse("data:image/png;base64,QUI=").ok().unwrap().decoded_len(), 2);
    assert_eq!(Image::parse("data:image/png;base64,QQ==").ok().unwrap().decoded_len(), 1);
}

#[test]
fn job_and_image_inputs_follow_the_shared_formats() {
    assert!(validate_job_id("ocr_abc-123_X").is_ok());
    for bad in ["ocr_", "job_1", "ocr_a/b", &format!("ocr_{}", "a".repeat(101))] {
        assert!(validate_job_id(bad).is_err(), "{bad}");
    }
    assert!(validate_image_data("data:image/png;base64,QUJD").is_ok());
    // The shared check is case sensitive, unlike the parser that follows it.
    assert!(validate_image_data("data:IMAGE/png;base64,QUJD").is_err());
    assert!(validate_image_data("data:text/plain;base64,QUJD").is_err());
}

// -- requests -----------------------------------------------------------------------------------

#[tokio::test]
async fn sends_the_configured_authorization_and_the_image_in_the_body() {
    let server = serve(|_, _| json_reply(json!({ "text": "Fixture result" }))).await;
    let mut model = model(&format!("{}/ocr", server.url));
    model.authorization = bearer("fixture-token");
    let result = call(&model).await;
    assert_eq!((result.success, result.text.as_str()), (true, "Fixture result"));
    let request = server.request(0);
    assert_eq!(request.line, "POST /ocr HTTP/1.1");
    assert_eq!(request.header("authorization"), Some("Bearer fixture-token"));
    assert_eq!(request.header("content-type"), Some("application/json"));
    let body: Value = serde_json::from_str(&request.text()).unwrap();
    assert_eq!(body["image"], png());
}

#[tokio::test]
async fn a_model_without_credentials_sends_no_authorization() {
    let server = serve(|_, _| json_reply(json!({ "text": "x" }))).await;
    assert!(call(&model(&server.url)).await.success);
    assert_eq!(server.request(0).header("authorization"), None);
}

#[tokio::test]
async fn named_secrets_reach_the_url_headers_and_body() {
    let server = serve(|_, _| json_reply(json!({ "text": "ok" }))).await;
    let mut model = model(&format!("{}/ocr?key={{{{secret.RAW}}}}", server.url));
    model.headers.insert("X-Provider-Token".into(), "{{secret.TOKEN}}".into());
    model.body = Some(r#"{"image":"{{base64}}","login":"{{secret.LOGIN}}"}"#.into());
    model.secrets = vec![
        secret("RAW", SecretEncoding::Raw, "raw-value"),
        secret("TOKEN", SecretEncoding::Bearer, "token-value"),
        secret("LOGIN", SecretEncoding::Basic, "demo:pass"),
    ];
    assert!(call(&model).await.success);
    let request = server.request(0);
    assert_eq!(request.line, "POST /ocr?key=raw-value HTTP/1.1");
    assert_eq!(request.header("x-provider-token"), Some("Bearer token-value"));
    let body: Value = serde_json::from_str(&request.text()).unwrap();
    assert_eq!(body, json!({ "image": PNG_BASE64, "login": "Basic ZGVtbzpwYXNz" }));
}

#[tokio::test]
async fn an_invalid_json_body_fails_before_anything_is_sent() {
    let server = serve(|_, _| json_reply(json!({ "text": "x" }))).await;
    let mut model = model(&server.url);
    model.body = Some("{broken".into());
    let result = call(&model).await;
    assert_eq!(error_of(&result), ("INVALID_REQUEST", "Invalid JSON in request body".to_string()));
    assert_eq!(server.count(), 0);
}

#[tokio::test]
async fn an_image_over_the_limit_is_refused_before_sending() {
    let server = serve(|_, _| json_reply(json!({ "text": "x" }))).await;
    let oversized = format!("data:image/png;base64,{}", "A".repeat((MAX_IMAGE_BYTES + 1) * 4 / 3 + 4));
    let result = recognize(&model(&server.url), &oversized, &CancellationToken::new(), Duration::from_secs(10)).await;
    let (code, message) = error_of(&result);
    assert_eq!(code, "LIMIT_EXCEEDED");
    assert!(message.contains("20 MB"));
    assert_eq!(server.count(), 0);
}

#[tokio::test]
async fn an_http_failure_is_an_error_not_text() {
    let server = serve(|_, _| Reply::Respond(401, vec![], b"Synthetic rejection".to_vec())).await;
    let result = call(&model(&server.url)).await;
    assert_eq!(error_of(&result), ("PROVIDER_ERROR", "API request failed with status 401".to_string()));
    assert_eq!(result.text, "");
}

#[tokio::test]
async fn responses_are_read_as_json_or_plain_text() {
    let server = serve(|_, _| Reply::Respond(200, vec![], b"  Plain OCR result\n".to_vec())).await;
    let mut text_model = model(&server.url);
    text_model.response_format = ResponseFormat::Text;
    let result = call(&text_model).await;
    assert_eq!((result.success, result.text.as_str()), (true, "Plain OCR result"));

    let server = serve(|_, _| json_reply(json!({ "status": "ok" }))).await;
    assert_eq!(error_of(&call(&model(&server.url)).await).0, "RESPONSE_INVALID");

    let server = serve(|_, _| json_reply(json!({ "result": {} }))).await;
    let mut path_model = model(&server.url);
    path_model.response_path = Some("result.text".into());
    let (code, message) = error_of(&call(&path_model).await);
    assert_eq!((code, message.as_str()), ("RESPONSE_INVALID", "Configured response path was not found or was empty"));

    let server = serve(|_, _| Reply::Respond(200, vec![], b"not json".to_vec())).await;
    assert_eq!(error_of(&call(&model(&server.url)).await).1, "API returned invalid JSON");
}

#[tokio::test]
async fn a_reply_declared_as_plain_text_is_the_text_itself_without_any_setting() {
    let plain = |body: &str, content_type: &str| {
        let (body, content_type) = (body.as_bytes().to_vec(), content_type.to_string());
        serve(move |_, _| Reply::Respond(200, vec![("Content-Type", content_type.clone())], body.clone()))
    };

    // JSON format with no setting changed: text/plain that is not JSON is the text.
    let server = plain("  Plain OCR result
", "text/plain; charset=utf-8").await;
    let result = call(&model(&server.url)).await;
    assert_eq!((result.success, result.text.as_str()), (true, "Plain OCR result"));

    // The same bytes with any other type are not trusted: an HTML page is an error, not a result.
    let server = plain("<html>login</html>", "text/html").await;
    assert_eq!(error_of(&call(&model(&server.url)).await).1, "API returned invalid JSON");
    let server = plain("Plain OCR result", "application/octet-stream").await;
    assert_eq!(error_of(&call(&model(&server.url)).await).0, "RESPONSE_INVALID");

    // text/plain that holds JSON still goes through the path.
    let server = plain(r#"{"text": "from json"}"#, "text/plain").await;
    let result = call(&model(&server.url)).await;
    assert_eq!((result.success, result.text.as_str()), (true, "from json"));

    // An empty plain-text reply is an error.
    let server = plain("   ", "text/plain").await;
    assert_eq!(error_of(&call(&model(&server.url)).await).1, "API returned an empty text response");
}

#[tokio::test]
async fn a_binary_body_carries_the_decoded_image_and_its_type() {
    let server = serve(|_, _| json_reply(json!({ "text": "ok" }))).await;
    let mut model = model(&server.url);
    model.request_body_type = BodyType::Binary;
    model.body = None;
    model.content_type = None;
    assert!(call(&model).await.success);
    let request = server.request(0);
    assert_eq!(request.header("content-type"), Some("image/png"));
    assert_eq!(request.body, STANDARD.decode(PNG_BASE64).unwrap());
}

#[tokio::test]
async fn a_multipart_body_has_the_image_and_secret_text_fields_with_its_own_boundary() {
    let server = serve(|_, _| json_reply(json!({ "text": "ok" }))).await;
    let mut model = model(&server.url);
    model.request_body_type = BodyType::Multipart;
    model.body = None;
    model.headers.insert("Content-Type".into(), "application/json".into());
    model.multipart_fields = vec![
        MultipartField { name: "file".into(), kind: FieldKind::Image, value: "capture".into() },
        MultipartField { name: "project".into(), kind: FieldKind::Text, value: "{{secret.PROJECT}}".into() },
    ];
    model.secrets = vec![secret("PROJECT", SecretEncoding::Raw, "fixture-project")];
    assert!(call(&model).await.success);
    let request = server.request(0);
    assert!(request.header("content-type").unwrap().starts_with("multipart/form-data; boundary="));
    let text = String::from_utf8_lossy(&request.body).into_owned();
    assert!(text.contains("name=\"file\"; filename=\"capture.png\""), "{text}");
    assert!(text.contains("Content-Type: image/png"));
    assert!(text.contains("name=\"project\""));
    assert!(text.contains("fixture-project"));
    assert!(find(&request.body, &STANDARD.decode(PNG_BASE64).unwrap()).is_some());
}

// -- limits, timeout and cancellation -----------------------------------------------------------

#[tokio::test]
async fn a_declared_oversized_response_is_refused_before_its_body_is_read() {
    let server = serve(|_, _| Reply::DeclareLength(MAX_RESPONSE_BYTES + 1)).await;
    let (code, message) = error_of(&call(&model(&server.url)).await);
    assert_eq!(code, "LIMIT_EXCEEDED");
    assert!(message.contains("10 MB"));
}

#[tokio::test]
async fn a_response_that_grows_past_the_limit_is_cut_off() {
    let server = serve(|_, _| Reply::Flood(12)).await;
    let (code, _) = error_of(&call(&model(&server.url)).await);
    assert_eq!(code, "LIMIT_EXCEEDED");
}

#[tokio::test]
async fn the_timeout_covers_a_server_that_never_answers() {
    let server = serve(|_, _| Reply::Stall).await;
    let result = recognize(&model(&server.url), &png(), &CancellationToken::new(), Duration::from_millis(150)).await;
    assert_eq!(error_of(&result), ("TIMEOUT", "API request timed out after 150 ms".to_string()));
}

#[tokio::test]
async fn cancelling_stops_a_request_that_is_waiting() {
    let server = serve(|_, _| Reply::Stall).await;
    let token = CancellationToken::new();
    let canceller = token.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(100)).await;
        canceller.cancel();
    });
    let started = Instant::now();
    let result = recognize(&model(&server.url), &png(), &token, Duration::from_secs(10)).await;
    assert_eq!(error_of(&result), ("CANCELLED", "API request cancelled".to_string()));
    assert!(started.elapsed() < Duration::from_secs(5));
}

#[test]
fn starting_a_job_again_cancels_the_earlier_request_with_that_id() {
    let jobs = ApiJobs::default();
    let (first, first_token) = jobs.start("ocr_1");
    let (second, second_token) = jobs.start("ocr_1");
    assert!(first_token.is_cancelled());
    assert!(!second_token.is_cancelled());
    jobs.finish("ocr_1", first); // a stale finish must not drop the newer job
    assert_eq!(jobs.jobs.lock().unwrap().len(), 1);
    jobs.cancel("ocr_1");
    assert!(second_token.is_cancelled());
    jobs.finish("ocr_1", second);
    assert!(jobs.jobs.lock().unwrap().is_empty());
}

// -- redirects and polling ----------------------------------------------------------------------

#[tokio::test]
async fn redirects_stay_inside_the_provider_origin() {
    let other = serve(|_, _| json_reply(json!({ "text": "leaked" }))).await;
    let other_url = other.url.clone();
    let provider = serve(move |_, request| {
        if request.line.starts_with("POST /away") {
            Reply::Respond(302, vec![("Location", format!("{other_url}/steal"))], Vec::new())
        } else if request.line.starts_with("POST /near") {
            Reply::Respond(307, vec![("Location", "/final".into())], Vec::new())
        } else {
            json_reply(json!({ "text": "arrived" }))
        }
    })
    .await;

    let mut away = model(&format!("{}/away", provider.url));
    away.authorization = Some(RuntimeAuth { kind: AuthType::ApiKey, header_name: "x-api-key".into(), value: "secret".into(), value_encoding: None });
    let result = call(&away).await;
    assert_eq!(error_of(&result), ("PROVIDER_ERROR", "API request failed with status 302".to_string()));
    assert_eq!(other.count(), 0, "the other origin never received the request");

    let result = call(&model(&format!("{}/near", provider.url))).await;
    assert_eq!((result.success, result.text.as_str()), (true, "arrived"));
    assert_eq!(provider.request(2).line, "POST /final HTTP/1.1");
}

fn poll_execution(source: OperationSource, selector: &str, attempts: u64) -> Execution {
    Execution::Poll {
        operation_source: source,
        operation_selector: selector.into(),
        status_path: "status".into(),
        success_values: vec!["succeeded".into()],
        failure_values: vec!["failed".into()],
        interval_ms: 1,
        max_attempts: attempts,
    }
}

#[tokio::test]
async fn polling_submits_once_then_polls_a_relative_operation_url_until_success() {
    let server = serve(|index, _| match index {
        0 => Reply::Respond(202, vec![("Operation-Location", "/operations/fixture".into())], br#"{"accepted":true}"#.to_vec()),
        1 => json_reply(json!({ "status": "running" })),
        _ => json_reply(json!({ "status": "succeeded", "result": { "text": "Polled OCR result" } })),
    })
    .await;
    let mut model = model(&format!("{}/ocr?token={{{{secret.TOKEN}}}}", server.url));
    model.secrets = vec![secret("TOKEN", SecretEncoding::Raw, "fixture")];
    model.authorization = bearer("poll-key");
    model.response_path = Some("result.text".into());
    model.execution = poll_execution(OperationSource::Header, "Operation-Location", 3);
    let result = call(&model).await;
    assert_eq!((result.success, result.text.as_str()), (true, "Polled OCR result"));
    assert_eq!(server.count(), 3);
    assert_eq!(server.request(0).line, "POST /ocr?token=fixture HTTP/1.1");
    assert_eq!(server.request(1).line, "GET /operations/fixture HTTP/1.1");
    assert_eq!(server.request(1).header("authorization"), Some("Bearer poll-key"));
    assert_eq!(server.request(1).header("content-type"), None);
}

#[tokio::test]
async fn polling_reads_the_operation_from_the_body_and_reports_failures_and_limits() {
    let server = serve(|index, _| match index {
        0 => json_reply(json!({ "operation": "/operations/a" })),
        _ => json_reply(json!({ "status": "failed" })),
    })
    .await;
    let mut failing = model(&server.url);
    failing.execution = poll_execution(OperationSource::Body, "operation", 3);
    assert_eq!(error_of(&call(&failing).await), ("PROVIDER_ERROR", "Provider job failed with status failed".to_string()));

    let server = serve(|index, _| {
        if index == 0 { json_reply(json!({ "operation": "/o" })) } else { json_reply(json!({ "status": "running" })) }
    })
    .await;
    let mut slow = model(&server.url);
    slow.execution = poll_execution(OperationSource::Body, "operation", 2);
    let expected = ("TIMEOUT", "Provider job did not complete before the polling limit".to_string());
    assert_eq!(error_of(&call(&slow).await), expected);
    assert_eq!(server.count(), 3);
}

#[tokio::test]
async fn polling_rejects_an_operation_url_on_another_origin_before_forwarding_credentials() {
    let location = "https://other.example/operations/fixture".to_string();
    let server = serve(move |_, _| Reply::Respond(202, vec![("Operation-Location", location.clone())], b"{}".to_vec())).await;
    let mut model = model(&server.url);
    model.authorization = bearer("fixture-secret");
    model.execution = poll_execution(OperationSource::Header, "Operation-Location", 1);
    let result = call(&model).await;
    assert_eq!(error_of(&result), ("RESPONSE_INVALID", "Polling operation URL must use the provider origin".to_string()));
    assert_eq!(server.count(), 1);
}

#[tokio::test]
async fn cancelling_while_polling_stops_before_another_provider_request() {
    let server = serve(|_, _| json_reply(json!({ "operation": "/operations/fixture" }))).await;
    let mut model = model(&server.url);
    let mut execution = poll_execution(OperationSource::Body, "operation", 2);
    if let Execution::Poll { interval_ms, .. } = &mut execution {
        *interval_ms = 5_000;
    }
    model.execution = execution;
    let token = CancellationToken::new();
    let canceller = token.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(150)).await;
        canceller.cancel();
    });
    let result = recognize(&model, &png(), &token, Duration::from_secs(20)).await;
    assert_eq!(error_of(&result).0, "CANCELLED");
    assert_eq!(server.count(), 1);
}

#[tokio::test]
async fn a_connection_test_returns_a_bounded_preview_and_the_elapsed_time() {
    let server = serve(|_, _| json_reply(json!({ "text": "x".repeat(250) }))).await;
    let result = test(&model(&server.url), &png(), &CancellationToken::new(), Duration::from_secs(10)).await;
    assert!(result.success);
    assert_eq!(result.text_preview.chars().count(), 200);
}

#[tokio::test]
async fn results_never_contain_credentials_from_the_request_or_the_provider() {
    let marker = "DO_NOT_LEAK_SECRET_MARKER";
    let server = serve(move |_, _| Reply::Respond(403, vec![], marker.as_bytes().to_vec())).await;
    let mut model = model(&format!("{}/?token={}", server.url, marker));
    model.authorization = bearer(marker);
    let result = call(&model).await;
    assert!(!serde_json::to_string(&result).unwrap().contains(marker));
}
