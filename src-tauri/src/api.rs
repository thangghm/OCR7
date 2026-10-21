//! Calls an OCR provider's API for a saved model. A port of electron/services/APIServiceMain.ts:
//! the request is built here from the saved model and its credentials, so the page never handles
//! credentials and cannot pair one with an address of its choosing.
//!
//! Limits: 20 MB of image, 10 MB of response, and one 60-second timer around the whole operation
//! (submit, polling and reading bodies). Redirects are followed only within the provider's origin,
//! so headers that carry credentials are never forwarded elsewhere. Nothing here logs a URL, a
//! header, a body or a credential.
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::{GeneralPurpose, GeneralPurposeConfig, STANDARD};
use base64::engine::DecodePaddingMode;
use base64::{alphabet, Engine};
use reqwest::{header::{HeaderName, HeaderValue}, Client, Method, Response};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, WebviewWindow};
use tokio_util::sync::CancellationToken;
use url::Url;

use crate::extraction::{extract_ocr_text, read_response_path};
use crate::models::{
    require_main, secret_spans, validate_model_id, with_models, AuthType, BasicEncoding, BodyType, Execution,
    FieldKind, OperationSource, ResponseFormat, RuntimeModel, RuntimeSecret, SecretEncoding,
};

pub const API_TIMEOUT: Duration = Duration::from_secs(60);
pub const TEST_TIMEOUT: Duration = Duration::from_secs(30);
pub const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;
pub const MAX_RESPONSE_BYTES: usize = 10 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;
const PREVIEW_CHARS: usize = 200;

pub(crate) struct ApiError {
    pub(crate) code: &'static str,
    pub(crate) message: String,
}

pub(crate) fn fail(code: &'static str, message: impl Into<String>) -> ApiError {
    ApiError { code, message: message.into() }
}

#[derive(Serialize)]
pub(crate) struct ErrorBody {
    code: &'static str,
    message: String,
}

#[derive(Serialize)]
pub struct RecognitionResult {
    text: String,
    success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<ErrorBody>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    success: bool,
    duration_ms: u64,
    text_preview: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<ErrorBody>,
}

pub(crate) fn recognition(result: Result<String, ApiError>) -> RecognitionResult {
    match result {
        Ok(text) => RecognitionResult { text, success: true, error: None },
        Err(error) => RecognitionResult {
            text: String::new(),
            success: false,
            error: Some(ErrorBody { code: error.code, message: error.message }),
        },
    }
}

// ---------------------------------------------------------------------------------------------
// Image data

struct Image {
    mime: String,
    base64: String,
}

impl Image {
    /// `data:image/<type>;base64,<data>`; the type is lowercased and line breaks are dropped, as
    /// shared/imagePayload.ts does.
    fn parse(data: &str) -> Result<Self, ApiError> {
        let invalid = || fail("INVALID_REQUEST", "Image data must be a base64 image data URL");
        let lower = data.to_ascii_lowercase();
        let rest = lower.strip_prefix("data:").ok_or_else(invalid)?;
        let split = rest.find(";base64,").ok_or_else(invalid)?;
        let mime = &rest[..split];
        let subtype = mime.strip_prefix("image/").ok_or_else(invalid)?;
        if subtype.is_empty() || !subtype.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'+' | b'-')) {
            return Err(invalid());
        }
        let payload = &data["data:".len() + split + ";base64,".len()..];
        if payload.is_empty() || !payload.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'=' | b'\r' | b'\n')) {
            return Err(invalid());
        }
        Ok(Self { mime: mime.to_string(), base64: payload.chars().filter(|c| *c != '\r' && *c != '\n').collect() })
    }

    /// The decoded size, as Node's Buffer.byteLength computes it.
    fn decoded_len(&self) -> usize {
        let padding = self.base64.bytes().rev().take(2).take_while(|b| *b == b'=').count();
        (self.base64.len() * 3 / 4).saturating_sub(padding)
    }

    fn bytes(&self) -> Result<Vec<u8>, ApiError> {
        // Node decodes leniently about padding; so does this.
        let engine = GeneralPurpose::new(
            &alphabet::STANDARD,
            GeneralPurposeConfig::new().with_decode_padding_mode(DecodePaddingMode::Indifferent),
        );
        engine
            .decode(&self.base64)
            .map_err(|_| fail("INVALID_REQUEST", "Image data must be a base64 image data URL"))
    }

    fn data_url(&self) -> String {
        format!("data:{};base64,{}", self.mime, self.base64)
    }

    fn extension(&self) -> String {
        let extension: String = self.mime.split('/').nth(1).unwrap_or("").chars().filter(char::is_ascii_alphanumeric).collect();
        if extension.is_empty() { "bin".into() } else { extension }
    }
}

/// Replaces every `{{name}}` (any letter case) among `names` with `with`.
fn replace_placeholders(text: &str, names: &[&str], with: &str) -> String {
    let lower = text.to_ascii_lowercase();
    let mut out = String::with_capacity(text.len());
    let mut from = 0;
    while from < text.len() {
        let hit = names
            .iter()
            .filter_map(|name| {
                let marker = format!("{{{{{name}}}}}");
                lower[from..].find(&marker).map(|offset| (from + offset, marker.len()))
            })
            .min_by_key(|(start, _)| *start);
        match hit {
            Some((start, length)) => {
                out.push_str(&text[from..start]);
                out.push_str(with);
                from = start + length;
            }
            None => break,
        }
    }
    out.push_str(&text[from..]);
    out
}

fn replace_image_placeholders(body: &str, image: &Image) -> String {
    let body = replace_placeholders(body, &["base64"], &image.base64);
    let body = replace_placeholders(&body, &["mime"], &image.mime);
    replace_placeholders(&body, &["file", "img"], &image.data_url())
}

// ---------------------------------------------------------------------------------------------
// Credentials in templates and headers

fn utf8_base64(value: &str) -> String {
    STANDARD.encode(value.as_bytes())
}

fn format_secret(secret: &RuntimeSecret) -> String {
    match secret.encoding {
        SecretEncoding::Bearer => format!("Bearer {}", secret.value),
        SecretEncoding::Basic => format!("Basic {}", utf8_base64(&secret.value)),
        SecretEncoding::Raw => secret.value.clone(),
    }
}

/// Fills `{{secret.NAME}}` in a template.
fn resolve_secrets(template: &str, secrets: &[RuntimeSecret]) -> Result<String, ApiError> {
    let mut out = String::with_capacity(template.len());
    let mut from = 0;
    for (range, id) in secret_spans(template) {
        let secret = secrets.iter().find(|secret| secret.id == id).filter(|secret| !secret.value.is_empty());
        let secret = secret.ok_or_else(|| fail("INVALID_REQUEST", format!("Secret slot {id} has no value")))?;
        out.push_str(&template[from..range.start]);
        out.push_str(&format_secret(secret));
        from = range.end;
    }
    out.push_str(&template[from..]);
    Ok(out)
}

/// Standard base64 text that decodes and encodes back to itself.
fn is_canonical_base64(value: &str) -> bool {
    !value.is_empty()
        && value.len() % 4 == 0
        && value.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
        && STANDARD.decode(value).map(|bytes| STANDARD.encode(bytes) == value).unwrap_or(false)
}

fn authorization_value(kind: AuthType, value: &str, encoding: Option<BasicEncoding>) -> String {
    match kind {
        AuthType::Bearer => format!("Bearer {value}"),
        AuthType::Basic => {
            let raw = encoding == Some(BasicEncoding::Raw) || (encoding.is_none() && !is_canonical_base64(value));
            format!("Basic {}", if raw { utf8_base64(value) } else { value.to_string() })
        }
        AuthType::ApiKey | AuthType::NoAuth => value.to_string(),
    }
}

pub(crate) type Headers = Vec<(String, String)>;

pub(crate) fn find_header(headers: &Headers, name: &str) -> Option<usize> {
    headers.iter().position(|(key, _)| key.eq_ignore_ascii_case(name))
}

fn remove_header(headers: &mut Headers, name: &str) {
    headers.retain(|(key, _)| !key.eq_ignore_ascii_case(name));
}

// ---------------------------------------------------------------------------------------------
// The request

pub(crate) enum Body {
    None,
    Text(String),
    Binary(Vec<u8>),
    Multipart(Vec<(String, Part)>),
}

pub(crate) enum Part {
    Text(String),
    Image { bytes: Vec<u8>, mime: String, filename: String },
}

struct Prepared {
    url: String,
    headers: Headers,
    body: Body,
}

/// The address and headers of a model's request, with secrets filled in and the authorization added.
pub(crate) fn target(model: &RuntimeModel) -> Result<(String, Headers), ApiError> {
    let mut headers: Headers = Vec::new();
    for (name, value) in &model.headers {
        headers.push((name.clone(), resolve_secrets(value, &model.secrets)?));
    }
    if let Some(auth) = model.authorization.as_ref().filter(|auth| auth.kind != AuthType::NoAuth) {
        let name = if auth.header_name.is_empty() { "Authorization" } else { auth.header_name.as_str() };
        remove_header(&mut headers, name);
        headers.push((name.to_string(), authorization_value(auth.kind, &auth.value, auth.value_encoding)));
    }
    Ok((resolve_secrets(&model.url, &model.secrets)?, headers))
}

fn prepare(model: &RuntimeModel, image: &Image) -> Result<Prepared, ApiError> {
    let (url, mut headers) = target(model)?;

    let body = match model.request_body_type {
        BodyType::Multipart => {
            // The boundary belongs to the multipart body, so a configured content type is dropped.
            remove_header(&mut headers, "content-type");
            let mut parts = Vec::new();
            for field in &model.multipart_fields {
                let part = match field.kind {
                    FieldKind::Image => Part::Image {
                        bytes: image.bytes()?,
                        mime: image.mime.clone(),
                        filename: format!("capture.{}", image.extension()),
                    },
                    FieldKind::Text => Part::Text(resolve_secrets(&field.value, &model.secrets)?),
                };
                parts.push((field.name.clone(), part));
            }
            Body::Multipart(parts)
        }
        BodyType::Binary => {
            if find_header(&headers, "content-type").is_none() {
                let content_type = model.content_type.clone().filter(|value| !value.is_empty()).unwrap_or_else(|| image.mime.clone());
                headers.push(("Content-Type".into(), content_type));
            }
            Body::Binary(image.bytes()?)
        }
        BodyType::Template => {
            if let Some(content_type) = model.content_type.as_ref().filter(|value| !value.is_empty()) {
                if find_header(&headers, "content-type").is_none() {
                    headers.push(("Content-Type".into(), content_type.clone()));
                }
            }
            match model.body.as_ref().filter(|body| !body.is_empty()) {
                None => Body::None,
                Some(template) => {
                    let body = replace_image_placeholders(&resolve_secrets(template, &model.secrets)?, image);
                    let is_json = find_header(&headers, "content-type").is_some_and(|index| headers[index].1.contains("application/json"));
                    if is_json && serde_json::from_str::<Value>(&body).is_err() {
                        return Err(fail("INVALID_REQUEST", "Invalid JSON in request body"));
                    }
                    Body::Text(body)
                }
            }
        }
    };
    Ok(Prepared { url, headers, body })
}

fn same_origin(left: &Url, right: &Url) -> bool {
    left.scheme() == right.scheme()
        && left.host_str() == right.host_str()
        && left.port_or_known_default() == right.port_or_known_default()
}

/// Follows redirects only inside the provider's origin.
pub(crate) fn client_for(origin: Url) -> Result<Client, ApiError> {
    let policy = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() >= MAX_REDIRECTS {
            attempt.error("too many redirects")
        } else if same_origin(attempt.url(), &origin) {
            attempt.follow()
        } else {
            attempt.stop()
        }
    });
    Client::builder()
        .redirect(policy)
        .user_agent(concat!("OCR7/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| fail("NETWORK_ERROR", "API request failed"))
}

pub(crate) async fn send(client: &Client, method: Method, url: &str, headers: &Headers, body: Body) -> Result<Response, ApiError> {
    let mut request = client.request(method, url);
    for (name, value) in headers {
        let name = HeaderName::from_bytes(name.as_bytes()).map_err(|_| fail("INVALID_REQUEST", "Header name or value is invalid"))?;
        let value = HeaderValue::from_str(value).map_err(|_| fail("INVALID_REQUEST", "Header name or value is invalid"))?;
        request = request.header(name, value);
    }
    request = match body {
        Body::None => request,
        Body::Text(text) => request.body(text),
        Body::Binary(bytes) => request.body(bytes),
        Body::Multipart(parts) => {
            let mut form = reqwest::multipart::Form::new();
            for (name, part) in parts {
                form = match part {
                    Part::Text(value) => form.text(name, value),
                    Part::Image { bytes, mime, filename } => {
                        let part = reqwest::multipart::Part::bytes(bytes)
                            .file_name(filename)
                            .mime_str(&mime)
                            .map_err(|_| fail("INVALID_REQUEST", "Image type is invalid"))?;
                        form.part(name, part)
                    }
                };
            }
            request.multipart(form)
        }
    };
    request.send().await.map_err(|_| fail("NETWORK_ERROR", "API request failed"))
}

/// The response body as text, refused as soon as it passes 10 MB.
pub(crate) async fn read_text(mut response: Response, what: &str) -> Result<String, ApiError> {
    let too_big = || fail("LIMIT_EXCEEDED", format!("{what} exceeds the 10 MB limit"));
    if response.content_length().is_some_and(|length| length > MAX_RESPONSE_BYTES as u64) {
        return Err(too_big());
    }
    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| fail("NETWORK_ERROR", "API request failed"))? {
        if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err(too_big());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn plain_text_payload(text: &str) -> Result<String, ApiError> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err(fail("RESPONSE_INVALID", "API returned an empty text response"));
    }
    Ok(trimmed.to_string())
}

/// The recognized text of a reply. A reply is read as JSON, except that one the provider declares as
/// plain text (`text/plain`) and that is not JSON is the text itself, so the editor needs no setting
/// for it. Any other reply that is not JSON, such as an HTML error page, stays an error.
fn extract_payload(model: &RuntimeModel, text: &str, declared_plain_text: bool) -> Result<String, ApiError> {
    if model.response_format == ResponseFormat::Text {
        return plain_text_payload(text);
    }
    let data: Value = match serde_json::from_str(text) {
        Ok(data) => data,
        Err(_) if declared_plain_text => return plain_text_payload(text),
        Err(_) => return Err(fail("RESPONSE_INVALID", "API returned invalid JSON")),
    };
    extract_ocr_text(&data, model.response_path.as_deref()).map_err(|message| fail("RESPONSE_INVALID", message))
}

async fn poll(
    model: &RuntimeModel,
    execution: &Execution,
    initial: Response,
    initial_url: &str,
    request_headers: &Headers,
    client: &Client,
) -> Result<String, ApiError> {
    let Execution::Poll { operation_source, operation_selector, status_path, success_values, failure_values, interval_ms, max_attempts } = execution
    else {
        return Err(fail("INTERNAL_ERROR", "Polling configuration is invalid"));
    };
    let initial_ok = initial.status().is_success();
    let initial_status = initial.status().as_u16();
    let operation_header = initial
        .headers()
        .get(operation_selector.as_str())
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let initial_text = read_text(initial, "API response").await?;
    if !initial_ok {
        return Err(fail("PROVIDER_ERROR", format!("API request failed with status {initial_status}")));
    }
    let initial_data: Value = serde_json::from_str(&initial_text)
        .map_err(|_| fail("RESPONSE_INVALID", "Polling submit response was not valid JSON"))?;
    let operation = match operation_source {
        OperationSource::Header => operation_header,
        OperationSource::Body => read_response_path(&initial_data, operation_selector).and_then(|value| value.as_str().map(str::to_string)),
    };
    let operation = operation
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| fail("RESPONSE_INVALID", "Polling operation URL was not found"))?;
    let base = Url::parse(initial_url).map_err(|_| fail("INVALID_REQUEST", "URL is invalid"))?;
    let operation_url = base.join(&operation).map_err(|_| fail("RESPONSE_INVALID", "Polling operation URL was invalid"))?;
    if !same_origin(&operation_url, &base) {
        return Err(fail("RESPONSE_INVALID", "Polling operation URL must use the provider origin"));
    }

    let mut poll_headers = request_headers.clone();
    remove_header(&mut poll_headers, "content-type");
    let success: Vec<String> = success_values.iter().map(|value| value.to_lowercase()).collect();
    let failure: Vec<String> = failure_values.iter().map(|value| value.to_lowercase()).collect();
    let mut delay = *interval_ms;
    for _ in 1..=*max_attempts {
        tokio::time::sleep(Duration::from_millis(delay)).await;
        let response = send(client, Method::GET, operation_url.as_str(), &poll_headers, Body::None).await?;
        let status = response.status();
        let retry_after = response
            .headers()
            .get("retry-after")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.trim().parse::<f64>().ok());
        let text = read_text(response, "API response").await?;
        if !status.is_success() {
            return Err(fail("PROVIDER_ERROR", format!("Polling failed with status {}", status.as_u16())));
        }
        let data: Value = serde_json::from_str(&text).map_err(|_| fail("RESPONSE_INVALID", "Polling response was not valid JSON"))?;
        let Some(Value::String(status_value)) = read_response_path(&data, status_path) else {
            return Err(fail("RESPONSE_INVALID", "Polling status path was not found"));
        };
        let normalized = status_value.to_lowercase();
        if failure.contains(&normalized) {
            return Err(fail("PROVIDER_ERROR", format!("Provider job failed with status {status_value}")));
        }
        if success.contains(&normalized) {
            return extract_payload(model, &text, false);
        }
        delay = match retry_after {
            Some(seconds) if seconds.is_finite() && seconds > 0.0 => ((seconds * 1000.0) as u64).min(30_000),
            _ => *interval_ms,
        };
    }
    Err(fail("TIMEOUT", "Provider job did not complete before the polling limit"))
}

async fn run(model: &RuntimeModel, image_data: &str) -> Result<String, ApiError> {
    let image = Image::parse(image_data)?;
    if image.decoded_len() > MAX_IMAGE_BYTES {
        return Err(fail("LIMIT_EXCEEDED", "Image exceeds the 20 MB API limit"));
    }
    let prepared = prepare(model, &image)?;
    let method = Method::from_bytes(model.method.as_bytes()).map_err(|_| fail("INVALID_REQUEST", "HTTP method is not supported"))?;
    let origin = Url::parse(&prepared.url).map_err(|_| fail("INVALID_REQUEST", "URL is invalid"))?;
    if origin.scheme() != "http" && origin.scheme() != "https" {
        return Err(fail("INVALID_REQUEST", "URL must use HTTP or HTTPS"));
    }
    let client = client_for(origin)?;
    let response = send(&client, method, &prepared.url, &prepared.headers, prepared.body).await?;

    if matches!(model.execution, Execution::Poll { .. }) {
        return poll(model, &model.execution, response, &prepared.url, &prepared.headers, &client).await;
    }
    let status = response.status();
    let declared_plain_text = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.trim_start().to_ascii_lowercase().starts_with("text/plain"));
    let text = read_text(response, "API response").await?;
    if !status.is_success() {
        return Err(fail("PROVIDER_ERROR", format!("API request failed with status {}", status.as_u16())));
    }
    extract_payload(model, &text, declared_plain_text)
}

/// Runs `work` under one timer and a cancellation token. Cancelling or running past `timeout` drops
/// the work, which also closes any request in flight.
pub(crate) async fn with_limits(
    work: impl std::future::Future<Output = Result<String, ApiError>>,
    cancel: &CancellationToken,
    timeout: Duration,
    what: &str,
) -> Result<String, ApiError> {
    tokio::select! {
        outcome = work => outcome,
        _ = cancel.cancelled() => Err(fail("CANCELLED", format!("{what} cancelled"))),
        _ = tokio::time::sleep(timeout) => {
            Err(fail("TIMEOUT", format!("{what} timed out after {} ms", timeout.as_millis())))
        }
    }
}

/// Reads the text of an image through the model's API.
pub async fn recognize(model: &RuntimeModel, image_data: &str, cancel: &CancellationToken, timeout: Duration) -> RecognitionResult {
    let started = Instant::now();
    let result = with_limits(run(model, image_data), cancel, timeout, "API request").await;
    eprintln!(
        "[API] recognize: {} in {} ms",
        match &result {
            Ok(_) => "completed".to_string(),
            Err(error) => format!("failed ({})", error.code),
        },
        started.elapsed().as_millis()
    );
    recognition(result)
}

pub async fn test(model: &RuntimeModel, image_data: &str, cancel: &CancellationToken, timeout: Duration) -> TestResult {
    let started = Instant::now();
    let result = recognize(model, image_data, cancel, timeout).await;
    TestResult {
        success: result.success,
        duration_ms: started.elapsed().as_millis() as u64,
        text_preview: if result.success { result.text.chars().take(PREVIEW_CHARS).collect() } else { String::new() },
        error: result.error,
    }
}

// ---------------------------------------------------------------------------------------------
// Commands

/// Requests in flight by job ID. Starting a job again cancels the earlier one with that ID.
#[derive(Default)]
pub struct ApiJobs {
    jobs: Mutex<HashMap<String, (u64, CancellationToken)>>,
    counter: Mutex<u64>,
}

impl ApiJobs {
    pub(crate) fn start(&self, job_id: &str) -> (u64, CancellationToken) {
        let mut counter = self.counter.lock().unwrap_or_else(|p| p.into_inner());
        *counter += 1;
        let token = CancellationToken::new();
        let mut jobs = self.jobs.lock().unwrap_or_else(|p| p.into_inner());
        if let Some((_, earlier)) = jobs.insert(job_id.to_string(), (*counter, token.clone())) {
            earlier.cancel();
        }
        (*counter, token)
    }

    pub(crate) fn cancel(&self, job_id: &str) {
        if let Some((_, token)) = self.jobs.lock().unwrap_or_else(|p| p.into_inner()).remove(job_id) {
            token.cancel();
        }
    }

    pub(crate) fn finish(&self, job_id: &str, generation: u64) {
        let mut jobs = self.jobs.lock().unwrap_or_else(|p| p.into_inner());
        if jobs.get(job_id).is_some_and(|(current, _)| *current == generation) {
            jobs.remove(job_id);
        }
    }
}

fn validate_job_id(value: &str) -> Result<(), String> {
    let valid = value.strip_prefix("ocr_").is_some_and(|rest| {
        (1..=100).contains(&rest.len()) && rest.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    });
    if valid { Ok(()) } else { Err("Job ID is invalid".into()) }
}

fn validate_image_data(value: &str) -> Result<(), String> {
    let valid = value.strip_prefix("data:image/").and_then(|rest| rest.split_once(";base64,")).is_some_and(|(subtype, _)| {
        !subtype.is_empty() && subtype.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '+' | '-'))
    });
    if valid { Ok(()) } else { Err("Image data must be a base64 image data URL".into()) }
}

#[tauri::command]
pub async fn api_call(
    window: WebviewWindow,
    app: AppHandle,
    jobs: tauri::State<'_, ApiJobs>,
    job_id: String,
    model_id: String,
    image_data: String,
) -> Result<RecognitionResult, String> {
    require_main(&window)?;
    validate_job_id(&job_id)?;
    validate_model_id(&model_id)?;
    validate_image_data(&image_data)?;
    let model = with_models(&app, |models| models.runtime(&model_id))?;
    let (generation, token) = jobs.start(&job_id);
    let result = recognize(&model, &image_data, &token, API_TIMEOUT).await;
    jobs.finish(&job_id, generation);
    Ok(result)
}

/// Tries an unsaved edit with a synthetic image. `model_id` names the saved model whose credentials
/// `keep` refers to.
#[tauri::command]
pub async fn api_test(
    window: WebviewWindow,
    app: AppHandle,
    jobs: tauri::State<'_, ApiJobs>,
    job_id: String,
    model_id: Option<String>,
    model: Value,
    image_data: String,
) -> Result<TestResult, String> {
    require_main(&window)?;
    validate_job_id(&job_id)?;
    validate_image_data(&image_data)?;
    let draft = with_models(&app, |models| models.runtime_draft(model_id.as_deref(), &model))?;
    let (generation, token) = jobs.start(&job_id);
    let result = test(&draft, &image_data, &token, TEST_TIMEOUT).await;
    jobs.finish(&job_id, generation);
    Ok(result)
}

#[tauri::command]
pub async fn api_cancel(window: WebviewWindow, jobs: tauri::State<'_, ApiJobs>, job_id: String) -> Result<(), String> {
    require_main(&window)?;
    validate_job_id(&job_id)?;
    jobs.cancel(&job_id);
    Ok(())
}

#[cfg(test)]
#[path = "api_tests.rs"]
pub(crate) mod tests;
