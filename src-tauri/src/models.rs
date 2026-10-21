//! Saved API models. The configuration lives in models.json, which only this module reads and writes
//! (it is not one of the renderer-callable stores); credentials live in the operating system's store.
//! The checks mirror shared/validation.ts, because the renderer is not trusted to have run them.
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::credentials::{Credentials, OsStore, RawStore};

const SCHEMA_VERSION: u64 = 3;
const MAX_MODEL_NAME_LENGTH: usize = 100;
const MAX_URL_LENGTH: usize = 2_048;
const MAX_HEADERS: usize = 50;
const MAX_HEADER_LENGTH: usize = 8_192;
const MAX_BODY_LENGTH: usize = 1024 * 1024;
const MAX_RESPONSE_PATH_LENGTH: usize = 500;
const HTTP_METHODS: [&str; 5] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
/// The words of SENSITIVE_HEADER_NAME in shared/validation.ts.
const SENSITIVE_HEADER_WORDS: [&str; 11] = [
    "authorization", "cookie", "apikey", "api-key", "api_key", "token", "secret", "credential",
    "subscriptionkey", "subscription-key", "subscription_key",
];

const UNAVAILABLE: &str = "Secure credential storage is unavailable on this system";
const UNLOCK_FAILED: &str = "A saved credential could not be unlocked. Edit the model and replace its credentials.";

// ---------------------------------------------------------------------------------------------
// Types. They serialize to the same JSON as the TypeScript contracts in shared/contracts.ts.

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub enum AuthType {
    Bearer,
    Basic,
    #[serde(rename = "API-Key")]
    ApiKey,
    #[serde(rename = "None")]
    NoAuth,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BasicEncoding {
    Raw,
    Base64,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImagePlaceholder {
    File,
    Base64,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BodyType {
    Template,
    Multipart,
    Binary,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ResponseFormat {
    Json,
    Text,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SecretEncoding {
    Raw,
    Bearer,
    Basic,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FieldKind {
    Text,
    Image,
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct MultipartField {
    pub name: String,
    pub kind: FieldKind,
    pub value: String,
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum Execution {
    Sync,
    Poll {
        operation_source: OperationSource,
        operation_selector: String,
        status_path: String,
        success_values: Vec<String>,
        failure_values: Vec<String>,
        interval_ms: u64,
        max_attempts: u64,
    },
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OperationSource {
    Header,
    Body,
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredAuth {
    #[serde(rename = "type")]
    pub kind: AuthType,
    pub header_name: String,
    pub has_secret: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value_encoding: Option<BasicEncoding>,
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredSlot {
    pub id: String,
    pub label: String,
    pub encoding: SecretEncoding,
    pub has_secret: bool,
}

/// A saved model as the editor sees it: everything except the credential values.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredModel {
    pub id: String,
    pub name: String,
    pub url: String,
    pub method: String,
    pub headers: BTreeMap<String, String>,
    pub body: Option<String>,
    pub authorization: Option<StoredAuth>,
    pub content_type: Option<String>,
    pub image_placeholder: Option<ImagePlaceholder>,
    pub response_path: Option<String>,
    pub request_body_type: BodyType,
    pub multipart_fields: Vec<MultipartField>,
    pub response_format: ResponseFormat,
    pub execution: Execution,
    pub secrets: Vec<StoredSlot>,
    pub provider_preset: Option<String>,
    pub created_at: u64,
}

/// The safe list item: no URL, headers, body or credential.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelSummary {
    pub id: String,
    pub name: String,
    pub method: String,
    pub endpoint_host: String,
    pub has_secret: bool,
    pub created_at: u64,
}

#[derive(Clone, PartialEq, Debug)]
pub enum SecretChange {
    Keep,
    Remove,
    Replace(String),
}

#[derive(Clone, Debug)]
pub struct InputAuth {
    pub kind: AuthType,
    pub header_name: String,
    pub secret: SecretChange,
    pub value_encoding: Option<BasicEncoding>,
}

#[derive(Clone, Debug)]
pub struct InputSlot {
    pub id: String,
    pub label: String,
    pub encoding: SecretEncoding,
    pub secret: SecretChange,
}

/// A validated model from the editor.
#[derive(Clone, Debug)]
pub struct ModelInput {
    pub name: String,
    pub url: String,
    pub method: String,
    pub headers: BTreeMap<String, String>,
    pub body: Option<String>,
    pub authorization: Option<InputAuth>,
    pub content_type: Option<String>,
    pub image_placeholder: Option<ImagePlaceholder>,
    pub response_path: Option<String>,
    pub request_body_type: BodyType,
    pub multipart_fields: Vec<MultipartField>,
    pub response_format: ResponseFormat,
    pub execution: Execution,
    pub secrets: Vec<InputSlot>,
    pub provider_preset: Option<String>,
}

// ---------------------------------------------------------------------------------------------
// Validation, in the same order and with the same messages as shared/validation.ts.

fn utf16_len(value: &str) -> usize {
    value.encode_utf16().count()
}

fn object<'a>(value: Option<&'a Value>, label: &str) -> Result<&'a Map<String, Value>, String> {
    value.and_then(Value::as_object).ok_or_else(|| format!("{label} must be an object"))
}

fn string(value: Option<&Value>, label: &str, max: usize, allow_empty: bool) -> Result<String, String> {
    match value {
        Some(Value::String(text)) if (allow_empty || !text.trim().is_empty()) && utf16_len(text) <= max => {
            Ok(text.clone())
        }
        _ => Err(format!("{label} is invalid")),
    }
}

fn nullable_string(value: Option<&Value>, label: &str, max: usize) -> Result<Option<String>, String> {
    if matches!(value, Some(Value::Null)) {
        return Ok(None);
    }
    string(value, label, max, true).map(Some)
}

/// A JSON number that is a whole number (JavaScript's Number.isInteger).
fn integer(value: Option<&Value>) -> Option<i64> {
    let number = value?.as_f64()?;
    (number.fract() == 0.0 && number.abs() < 9.0e15).then_some(number as i64)
}

fn has_line_break(value: &str) -> bool {
    value.contains(['\r', '\n'])
}

fn validate_headers(value: Option<&Value>) -> Result<BTreeMap<String, String>, String> {
    let input = object(value, "headers")?;
    if input.len() > MAX_HEADERS {
        return Err("Too many headers".into());
    }
    let mut headers = BTreeMap::new();
    for (key, raw) in input {
        let header_value = string(Some(raw), &format!("header {key}"), MAX_HEADER_LENGTH, true)?;
        if key.is_empty() || utf16_len(key) > 200 || key.contains(['\r', '\n', ':']) || has_line_break(&header_value) {
            return Err("Header name or value is invalid".into());
        }
        headers.insert(key.clone(), header_value);
    }
    Ok(headers)
}

fn validate_url(value: Option<&Value>) -> Result<String, String> {
    let text = string(value, "url", MAX_URL_LENGTH, false)?;
    let parsed = url::Url::parse(&text).map_err(|_| "URL is invalid".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("URL must use HTTP or HTTPS".into());
    }
    Ok(text)
}

fn validate_secret_change(value: Option<&Value>, label: &str) -> Result<SecretChange, String> {
    let input = object(value, &format!("{label} secret"))?;
    match input.get("action").and_then(Value::as_str) {
        Some("keep") => Ok(SecretChange::Keep),
        Some("remove") => Ok(SecretChange::Remove),
        Some("replace") => {
            string(input.get("value"), &format!("{label} value"), MAX_HEADER_LENGTH, false).map(SecretChange::Replace)
        }
        _ => Err("Authorization secret action is invalid".into()),
    }
}

fn parse_secret_encoding(value: Option<&Value>) -> Option<SecretEncoding> {
    match value.and_then(Value::as_str) {
        Some("raw") => Some(SecretEncoding::Raw),
        Some("bearer") => Some(SecretEncoding::Bearer),
        Some("basic") => Some(SecretEncoding::Basic),
        _ => None,
    }
}

fn is_slot_id(id: &str) -> bool {
    let mut chars = id.chars();
    chars.next().is_some_and(|first| first.is_ascii_uppercase())
        && chars.all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
}

fn validate_secret_slots(value: Option<&Value>) -> Result<Vec<InputSlot>, String> {
    let Some(value) = value else { return Ok(Vec::new()) };
    let items = match value.as_array() {
        Some(items) if items.len() <= 20 => items,
        _ => return Err("Secret slots are invalid".into()),
    };
    let mut seen = HashSet::new();
    let mut slots = Vec::new();
    for (index, item) in items.iter().enumerate() {
        let input = object(Some(item), &format!("secret slot {}", index + 1))?;
        let id = string(input.get("id"), "secret slot ID", 64, false)?.to_uppercase();
        if !is_slot_id(&id) || !seen.insert(id.clone()) {
            return Err("Secret slot IDs must be unique names such as API_KEY".into());
        }
        let encoding = parse_secret_encoding(input.get("encoding"))
            .ok_or_else(|| "Secret slot encoding is invalid".to_string())?;
        slots.push(InputSlot {
            label: string(input.get("label"), "secret slot label", 100, false)?.trim().to_string(),
            secret: validate_secret_change(input.get("secret"), &format!("secret slot {id}"))?,
            id,
            encoding,
        });
    }
    Ok(slots)
}

fn validate_multipart_fields(value: Option<&Value>) -> Result<Vec<MultipartField>, String> {
    let Some(value) = value else { return Ok(Vec::new()) };
    let items = match value.as_array() {
        Some(items) if items.len() <= 50 => items,
        _ => return Err("Multipart fields are invalid".into()),
    };
    let mut fields = Vec::new();
    for (index, item) in items.iter().enumerate() {
        let input = object(Some(item), &format!("multipart field {}", index + 1))?;
        let kind = match input.get("kind").and_then(Value::as_str) {
            Some("text") => FieldKind::Text,
            Some("image") => FieldKind::Image,
            _ => return Err("Multipart field kind is invalid".into()),
        };
        let name = string(input.get("name"), "multipart field name", 200, false)?.trim().to_string();
        if has_line_break(&name) {
            return Err("Multipart field name is invalid".into());
        }
        let empty = Value::String(String::new());
        let value = string(Some(input.get("value").filter(|v| !v.is_null()).unwrap_or(&empty)), "multipart field value", MAX_BODY_LENGTH, true)?;
        fields.push(MultipartField { name, kind, value });
    }
    Ok(fields)
}

fn string_list(value: Option<&Value>, label: &str) -> Result<Vec<String>, String> {
    let items = match value.and_then(Value::as_array) {
        Some(items) if !items.is_empty() && items.len() <= 20 => items,
        _ => return Err(format!("{label} is invalid")),
    };
    items.iter().map(|item| string(Some(item), label, 100, false).map(|text| text.trim().to_string())).collect()
}

fn validate_execution(value: Option<&Value>) -> Result<Execution, String> {
    let Some(value) = value else { return Ok(Execution::Sync) };
    let input = object(Some(value), "execution")?;
    match input.get("type").and_then(Value::as_str) {
        Some("sync") => return Ok(Execution::Sync),
        Some("poll") => {}
        _ => return Err("Execution type is invalid".into()),
    }
    let operation_source = match input.get("operationSource").and_then(Value::as_str) {
        Some("header") => OperationSource::Header,
        Some("body") => OperationSource::Body,
        _ => return Err("Polling operation source is invalid".into()),
    };
    let interval_ms = integer(input.get("intervalMs"))
        .filter(|value| (250..=30_000).contains(value))
        .ok_or_else(|| "Polling interval must be between 250 and 30000 ms".to_string())?;
    let max_attempts = integer(input.get("maxAttempts"))
        .filter(|value| (1..=240).contains(value))
        .ok_or_else(|| "Polling attempts must be between 1 and 240".to_string())?;
    Ok(Execution::Poll {
        operation_source,
        operation_selector: string(input.get("operationSelector"), "polling operation selector", 500, false)?.trim().to_string(),
        status_path: string(input.get("statusPath"), "polling status path", 500, false)?.trim().to_string(),
        success_values: string_list(input.get("successValues"), "polling success values")?,
        failure_values: string_list(input.get("failureValues"), "polling failure values")?,
        interval_ms: interval_ms as u64,
        max_attempts: max_attempts as u64,
    })
}

fn validate_authorization(value: Option<&Value>) -> Result<Option<InputAuth>, String> {
    if matches!(value, Some(Value::Null)) {
        return Ok(None);
    }
    let input = object(value, "authorization")?;
    let kind = match input.get("type").and_then(Value::as_str) {
        Some("Bearer") => AuthType::Bearer,
        Some("Basic") => AuthType::Basic,
        Some("API-Key") => AuthType::ApiKey,
        Some("None") => AuthType::NoAuth,
        _ => return Err("Authorization type is invalid".into()),
    };
    let header_name = string(input.get("headerName"), "authorization header", 200, false)?;
    if header_name.contains(['\r', '\n', ':']) {
        return Err("Authorization header is invalid".into());
    }
    let encoding = match input.get("valueEncoding") {
        None => None,
        Some(Value::String(text)) if text == "raw" => Some(BasicEncoding::Raw),
        Some(Value::String(text)) if text == "base64" => Some(BasicEncoding::Base64),
        Some(_) => return Err("Basic authorization encoding is invalid".into()),
    };
    Ok(Some(InputAuth {
        kind,
        header_name,
        secret: validate_secret_change(input.get("secret"), "authorization")?,
        value_encoding: if kind == AuthType::Basic { encoding } else { None },
    }))
}

/// Where a template refers to a slot as `{{secret.NAME}}`: the byte range of the whole reference
/// and the slot name.
pub fn secret_spans(template: &str) -> Vec<(std::ops::Range<usize>, String)> {
    const OPEN: &str = "{{secret.";
    let bytes = template.as_bytes();
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(offset) = template[from..].find(OPEN) {
        let open = from + offset;
        let start = open + OPEN.len();
        let mut end = start;
        if end < bytes.len() && bytes[end].is_ascii_uppercase() {
            end += 1;
            while end < bytes.len() && (bytes[end].is_ascii_uppercase() || bytes[end].is_ascii_digit() || bytes[end] == b'_') {
                end += 1;
            }
            if template[end..].starts_with("}}") {
                found.push((open..end + 2, template[start..end].to_string()));
                from = end + 2;
                continue;
            }
        }
        from = open + 1;
    }
    found
}

/// The slot names a template refers to.
pub fn secret_references(template: &str) -> Vec<String> {
    secret_spans(template).into_iter().map(|(_, id)| id).collect()
}

fn is_sensitive_header(name: &str) -> bool {
    let lower = name.to_lowercase();
    SENSITIVE_HEADER_WORDS.iter().any(|word| lower.contains(word))
}

pub fn validate_model_input(value: &Value) -> Result<ModelInput, String> {
    let input = object(Some(value), "model")?;
    let method = string(input.get("method"), "method", 10, false)?.to_uppercase();
    if !HTTP_METHODS.contains(&method.as_str()) {
        return Err("HTTP method is not supported".into());
    }
    let image_placeholder = match input.get("imagePlaceholder") {
        Some(Value::Null) => None,
        Some(Value::String(text)) if text == "file" => Some(ImagePlaceholder::File),
        Some(Value::String(text)) if text == "base64" => Some(ImagePlaceholder::Base64),
        _ => return Err("Image placeholder is invalid".into()),
    };

    let authorization = validate_authorization(input.get("authorization"))?;
    let secrets = validate_secret_slots(input.get("secrets"))?;
    let mut headers = validate_headers(input.get("headers"))?;
    if let Some(auth) = &authorization {
        headers.retain(|key, _| !key.eq_ignore_ascii_case(&auth.header_name));
    } else if headers.iter().any(|(key, header_value)| is_sensitive_header(key) && secret_references(header_value).is_empty()) {
        return Err("Credentials must use the authorization field or a secret slot".into());
    }

    let request_body_type = match input.get("requestBodyType") {
        None => BodyType::Template,
        Some(Value::String(text)) if text == "template" => BodyType::Template,
        Some(Value::String(text)) if text == "multipart" => BodyType::Multipart,
        Some(Value::String(text)) if text == "binary" => BodyType::Binary,
        Some(_) => return Err("Request body type is invalid".into()),
    };
    let multipart_fields = validate_multipart_fields(input.get("multipartFields"))?;
    if request_body_type == BodyType::Multipart
        && multipart_fields.iter().filter(|field| field.kind == FieldKind::Image).count() != 1
    {
        return Err("Multipart requests require exactly one image field".into());
    }
    if request_body_type != BodyType::Multipart && !multipart_fields.is_empty() {
        return Err("Multipart fields require multipart request type".into());
    }
    let response_format = match input.get("responseFormat") {
        None => ResponseFormat::Json,
        Some(Value::String(text)) if text == "json" => ResponseFormat::Json,
        Some(Value::String(text)) if text == "text" => ResponseFormat::Text,
        Some(_) => return Err("Response format is invalid".into()),
    };
    let provider_preset = match input.get("providerPreset") {
        None => None,
        value => nullable_string(value, "provider preset", 100)?,
    };
    let execution = validate_execution(input.get("execution"))?;
    if matches!(execution, Execution::Poll { .. }) && response_format != ResponseFormat::Json {
        return Err("Polling requires a JSON response".into());
    }

    let mut templates: Vec<&str> = Vec::new();
    if let Some(Value::String(url)) = input.get("url") {
        templates.push(url);
    }
    templates.extend(headers.values().map(String::as_str));
    if let Some(Value::String(body)) = input.get("body") {
        templates.push(body);
    }
    templates.extend(multipart_fields.iter().filter(|f| f.kind == FieldKind::Text).map(|f| f.value.as_str()));
    let available: HashSet<&str> = secrets.iter().map(|slot| slot.id.as_str()).collect();
    for template in templates {
        for id in secret_references(template) {
            if !available.contains(id.as_str()) {
                return Err(format!("Secret slot {id} is referenced but not configured"));
            }
        }
    }

    Ok(ModelInput {
        name: string(input.get("name"), "name", MAX_MODEL_NAME_LENGTH, false)?.trim().to_string(),
        url: validate_url(input.get("url"))?,
        method,
        headers,
        body: nullable_string(input.get("body"), "body", MAX_BODY_LENGTH)?,
        authorization,
        content_type: nullable_string(input.get("contentType"), "content type", 200)?,
        image_placeholder,
        response_path: nullable_string(input.get("responsePath"), "response path", MAX_RESPONSE_PATH_LENGTH)?,
        request_body_type,
        multipart_fields,
        response_format,
        execution,
        secrets,
        provider_preset,
    })
}

pub fn validate_model_id(value: &str) -> Result<(), String> {
    let valid = value.strip_prefix("model_").is_some_and(|rest| {
        (1..=100).contains(&rest.len()) && rest.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    });
    if valid { Ok(()) } else { Err("Model ID is invalid".into()) }
}

// ---------------------------------------------------------------------------------------------
// Repository

fn auth_key(model_id: &str) -> String {
    format!("{model_id}/auth")
}

fn slot_key(model_id: &str, slot: &str) -> String {
    format!("{model_id}/slot/{slot}")
}

fn now_millis() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|elapsed| elapsed.as_millis() as u64).unwrap_or(0)
}

pub struct Repository<R: RawStore> {
    path: PathBuf,
    credentials: Credentials<R>,
}

impl<R: RawStore> Repository<R> {
    pub fn new(path: PathBuf, raw: R) -> Self {
        Self { path, credentials: Credentials::new(raw) }
    }

    /// No file means no models. A damaged file or a newer schema is reported and never rewritten.
    fn load(&self) -> Result<Vec<StoredModel>, String> {
        let bytes = match fs::read(&self.path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(_) => return Err("Saved API models could not be read".into()),
        };
        let raw: Value = serde_json::from_slice(&bytes).map_err(|_| "Saved API models are invalid".to_string())?;
        match raw.get("schemaVersion").and_then(Value::as_u64) {
            Some(SCHEMA_VERSION) => {}
            Some(_) => return Err("The saved model schema is not supported by this version".into()),
            None => return Err("Saved API models are invalid".into()),
        }
        let models: Vec<StoredModel> = serde_json::from_value(raw.get("apiModels").cloned().unwrap_or(Value::Null))
            .map_err(|_| "Saved API models are invalid".to_string())?;
        for model in &models {
            validate_stored(model)?;
        }
        Ok(models)
    }

    fn save(&self, models: &[StoredModel]) -> Result<(), String> {
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir).map_err(|_| "Models could not be saved".to_string())?;
        }
        let bytes = serde_json::to_vec_pretty(&json!({ "schemaVersion": SCHEMA_VERSION, "apiModels": models }))
            .map_err(|_| "Models could not be saved".to_string())?;
        // Written beside the file and renamed over it, so a crash cannot leave a half-written store.
        let temporary = self.path.with_extension("json.tmp");
        fs::write(&temporary, bytes).map_err(|_| "Models could not be saved".to_string())?;
        fs::rename(&temporary, &self.path).map_err(|_| "Models could not be saved".to_string())
    }

    pub fn list(&self) -> Result<Vec<ModelSummary>, String> {
        Ok(self.load()?.iter().map(summary).collect())
    }

    pub fn get(&self, id: &str) -> Result<Option<StoredModel>, String> {
        validate_model_id(id)?;
        Ok(self.load()?.into_iter().find(|model| model.id == id))
    }

    pub fn add(&self, value: &Value) -> Result<ModelSummary, String> {
        let input = validate_model_input(value)?;
        let keeps = input.authorization.as_ref().is_some_and(|auth| auth.secret == SecretChange::Keep)
            || input.secrets.iter().any(|slot| slot.secret == SecretChange::Keep);
        if keeps {
            return Err("A new model cannot keep an existing credential".into());
        }
        let mut models = self.load()?;
        let id = format!("model_{}", uuid::Uuid::new_v4());
        let model = self.apply(&input, None, id.clone(), now_millis())?;
        models.push(model.clone());
        if let Err(error) = self.save(&models) {
            self.forget(&model);
            return Err(error);
        }
        Ok(summary(&model))
    }

    pub fn update(&self, id: &str, value: &Value) -> Result<ModelSummary, String> {
        validate_model_id(id)?;
        let input = validate_model_input(value)?;
        let mut models = self.load()?;
        let index = models.iter().position(|model| model.id == id).ok_or("API model was not found")?;
        let existing = models[index].clone();
        let updated = self.apply(&input, Some(&existing), id.to_string(), existing.created_at)?;
        models[index] = updated.clone();
        self.save(&models)?;
        // Credentials that no longer belong to the model go after the new state is saved.
        if !updated.authorization.as_ref().is_some_and(|auth| auth.has_secret) {
            let _ = self.credentials.delete(&auth_key(id));
        }
        for slot in &existing.secrets {
            let kept = updated.secrets.iter().any(|item| item.id == slot.id && item.has_secret);
            if !kept {
                let _ = self.credentials.delete(&slot_key(id, &slot.id));
            }
        }
        Ok(summary(&updated))
    }

    pub fn delete(&self, id: &str) -> Result<Vec<ModelSummary>, String> {
        validate_model_id(id)?;
        let mut models = self.load()?;
        let index = models.iter().position(|model| model.id == id).ok_or("API model was not found")?;
        let removed = models.remove(index);
        self.save(&models)?;
        self.forget(&removed);
        Ok(models.iter().map(summary).collect())
    }

    /// Builds the stored form of an edit, writing replaced credentials to the secure store first.
    fn apply(&self, input: &ModelInput, existing: Option<&StoredModel>, id: String, created_at: u64) -> Result<StoredModel, String> {
        let authorization = match &input.authorization {
            Some(auth) if auth.kind != AuthType::NoAuth => {
                let had = existing.and_then(|model| model.authorization.as_ref()).is_some_and(|stored| stored.has_secret);
                let has_secret = match &auth.secret {
                    SecretChange::Keep => had,
                    SecretChange::Remove => false,
                    SecretChange::Replace(value) => {
                        self.credentials.set(&auth_key(&id), value).map_err(|_| UNAVAILABLE.to_string())?;
                        true
                    }
                };
                Some(StoredAuth { kind: auth.kind, header_name: auth.header_name.clone(), has_secret, value_encoding: auth.value_encoding })
            }
            _ => None,
        };
        let mut secrets = Vec::new();
        for slot in &input.secrets {
            let had = existing
                .and_then(|model| model.secrets.iter().find(|item| item.id == slot.id))
                .is_some_and(|stored| stored.has_secret);
            let has_secret = match &slot.secret {
                SecretChange::Keep => had,
                SecretChange::Remove => false,
                SecretChange::Replace(value) => {
                    self.credentials.set(&slot_key(&id, &slot.id), value).map_err(|_| UNAVAILABLE.to_string())?;
                    true
                }
            };
            secrets.push(StoredSlot { id: slot.id.clone(), label: slot.label.clone(), encoding: slot.encoding, has_secret });
        }
        Ok(StoredModel {
            id,
            name: input.name.clone(),
            url: input.url.clone(),
            method: input.method.clone(),
            headers: input.headers.clone(),
            body: input.body.clone(),
            authorization,
            content_type: input.content_type.clone(),
            image_placeholder: input.image_placeholder,
            response_path: input.response_path.clone(),
            request_body_type: input.request_body_type,
            multipart_fields: input.multipart_fields.clone(),
            response_format: input.response_format,
            execution: input.execution.clone(),
            secrets,
            provider_preset: input.provider_preset.clone(),
            created_at,
        })
    }

    /// Removes every credential of a model; used when a model is deleted or a new one failed to save.
    fn forget(&self, model: &StoredModel) {
        let _ = self.credentials.delete(&auth_key(&model.id));
        for slot in &model.secrets {
            let _ = self.credentials.delete(&slot_key(&model.id, &slot.id));
        }
    }
}

/// A credential value, only ever held while a request is built. It is never logged or serialized.
pub struct RuntimeSecret {
    pub id: String,
    pub encoding: SecretEncoding,
    pub value: String,
}

pub struct RuntimeAuth {
    pub kind: AuthType,
    pub header_name: String,
    pub value: String,
    pub value_encoding: Option<BasicEncoding>,
}

/// A model with its credentials, as the request engine needs it.
pub struct RuntimeModel {
    pub url: String,
    pub method: String,
    pub headers: BTreeMap<String, String>,
    pub body: Option<String>,
    pub authorization: Option<RuntimeAuth>,
    pub content_type: Option<String>,
    pub response_path: Option<String>,
    pub request_body_type: BodyType,
    pub multipart_fields: Vec<MultipartField>,
    pub response_format: ResponseFormat,
    pub execution: Execution,
    pub secrets: Vec<RuntimeSecret>,
    pub provider_preset: Option<String>,
}

impl<R: RawStore> Repository<R> {
    fn read_credential(&self, key: &str) -> Result<String, String> {
        self.credentials.get(key).ok().flatten().ok_or_else(|| UNLOCK_FAILED.to_string())
    }

    /// A saved model with its credentials. A credential that is flagged as saved but cannot be read
    /// is an explicit failure that leaves the stored data alone.
    pub fn runtime(&self, id: &str) -> Result<RuntimeModel, String> {
        validate_model_id(id)?;
        let model = self.load()?.into_iter().find(|model| model.id == id).ok_or("API model was not found")?;
        let authorization = match &model.authorization {
            Some(auth) if auth.has_secret => Some(RuntimeAuth {
                kind: auth.kind,
                header_name: auth.header_name.clone(),
                value: self.read_credential(&auth_key(id))?,
                value_encoding: auth.value_encoding,
            }),
            _ => None,
        };
        let mut secrets = Vec::new();
        for slot in &model.secrets {
            let value = if slot.has_secret { self.read_credential(&slot_key(id, &slot.id))? } else { String::new() };
            secrets.push(RuntimeSecret { id: slot.id.clone(), encoding: slot.encoding, value });
        }
        Ok(RuntimeModel {
            url: model.url,
            method: model.method,
            headers: model.headers,
            body: model.body,
            authorization,
            content_type: model.content_type,
            response_path: model.response_path,
            request_body_type: model.request_body_type,
            multipart_fields: model.multipart_fields,
            response_format: model.response_format,
            execution: model.execution,
            secrets,
            provider_preset: model.provider_preset,
        })
    }

    /// An unsaved edit, for testing a connection. `keep` takes the credential of the saved model
    /// `existing_id`, as in the Electron build.
    pub fn runtime_draft(&self, existing_id: Option<&str>, value: &Value) -> Result<RuntimeModel, String> {
        let input = validate_model_input(value)?;
        let existing = match existing_id {
            None => None,
            Some(id) => {
                validate_model_id(id)?;
                Some(self.load()?.into_iter().find(|model| model.id == id).ok_or("API model was not found")?)
            }
        };
        let resolve = |change: &SecretChange, key: Option<String>| -> Result<String, String> {
            match change {
                SecretChange::Replace(value) => Ok(value.clone()),
                SecretChange::Remove => Ok(String::new()),
                SecretChange::Keep => match key {
                    Some(key) => self.read_credential(&key),
                    None => Ok(String::new()),
                },
            }
        };
        let authorization = match &input.authorization {
            Some(auth) if auth.kind != AuthType::NoAuth => {
                let key = existing
                    .as_ref()
                    .filter(|model| model.authorization.as_ref().is_some_and(|stored| stored.has_secret))
                    .map(|model| auth_key(&model.id));
                Some(RuntimeAuth {
                    kind: auth.kind,
                    header_name: auth.header_name.clone(),
                    value: resolve(&auth.secret, key)?,
                    value_encoding: auth.value_encoding,
                })
            }
            _ => None,
        };
        let mut secrets = Vec::new();
        for slot in &input.secrets {
            let key = existing.as_ref().and_then(|model| {
                model.secrets.iter().find(|item| item.id == slot.id && item.has_secret).map(|_| slot_key(&model.id, &slot.id))
            });
            secrets.push(RuntimeSecret { id: slot.id.clone(), encoding: slot.encoding, value: resolve(&slot.secret, key)? });
        }
        Ok(RuntimeModel {
            url: input.url,
            method: input.method,
            headers: input.headers,
            body: input.body,
            authorization,
            content_type: input.content_type,
            response_path: input.response_path,
            request_body_type: input.request_body_type,
            multipart_fields: input.multipart_fields,
            response_format: input.response_format,
            execution: input.execution,
            secrets,
            provider_preset: input.provider_preset,
        })
    }
}

fn summary(model: &StoredModel) -> ModelSummary {
    ModelSummary {
        id: model.id.clone(),
        name: model.name.clone(),
        method: model.method.clone(),
        endpoint_host: url::Url::parse(&model.url).ok().and_then(|url| url.host_str().map(str::to_string)).unwrap_or_default(),
        has_secret: model.authorization.as_ref().is_some_and(|auth| auth.has_secret)
            || model.secrets.iter().any(|slot| slot.has_secret),
        created_at: model.created_at,
    }
}

/// A stored model passes the same checks as an edit, with its credentials treated as removed.
fn validate_stored(model: &StoredModel) -> Result<(), String> {
    validate_model_id(&model.id)?;
    let mut value = serde_json::to_value(model).map_err(|_| "Saved API model is invalid".to_string())?;
    if let Some(auth) = value.get_mut("authorization").and_then(Value::as_object_mut) {
        auth.insert("secret".into(), json!({ "action": "remove" }));
    }
    if let Some(slots) = value.get_mut("secrets").and_then(Value::as_array_mut) {
        for slot in slots.iter_mut().filter_map(Value::as_object_mut) {
            slot.insert("secret".into(), json!({ "action": "remove" }));
        }
    }
    validate_model_input(&value).map(|_| ()).map_err(|_| "Saved API model is invalid".to_string())
}

// ---------------------------------------------------------------------------------------------
// Commands. Only the main window may use them: the capture overlays share its permissions.

/// Serializes changes, so two edits never interleave their file and credential writes.
#[derive(Default)]
pub struct Models {
    lock: Mutex<()>,
}

pub fn require_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" { Ok(()) } else { Err("This window cannot use API models".into()) }
}

fn open(app: &AppHandle) -> Result<Repository<OsStore>, String> {
    let dir = app.path().app_data_dir().map_err(|_| "The data folder is unavailable".to_string())?;
    Ok(Repository::new(dir.join("models.json"), OsStore::new(&app.config().identifier)))
}

/// Runs against the saved models; the caller has already checked the window.
pub fn with_models<T>(app: &AppHandle, run: impl FnOnce(&Repository<OsStore>) -> Result<T, String>) -> Result<T, String> {
    let state = app.state::<Models>();
    let _guard = state.lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    run(&open(app)?)
}

fn with_repository<T>(
    window: &WebviewWindow,
    app: &AppHandle,
    run: impl FnOnce(&Repository<OsStore>) -> Result<T, String>,
) -> Result<T, String> {
    require_main(window)?;
    with_models(app, run)
}

#[tauri::command]
pub async fn models_list(window: WebviewWindow, app: AppHandle) -> Result<Vec<ModelSummary>, String> {
    with_repository(&window, &app, |repository| repository.list())
}

#[tauri::command]
pub async fn models_get(window: WebviewWindow, app: AppHandle, id: String) -> Result<Option<StoredModel>, String> {
    with_repository(&window, &app, |repository| repository.get(&id))
}

#[tauri::command]
pub async fn models_add(window: WebviewWindow, app: AppHandle, model: Value) -> Result<ModelSummary, String> {
    with_repository(&window, &app, |repository| repository.add(&model))
}

#[tauri::command]
pub async fn models_update(window: WebviewWindow, app: AppHandle, id: String, model: Value) -> Result<ModelSummary, String> {
    with_repository(&window, &app, |repository| repository.update(&id, &model))
}

#[tauri::command]
pub async fn models_delete(window: WebviewWindow, app: AppHandle, id: String) -> Result<Vec<ModelSummary>, String> {
    with_repository(&window, &app, |repository| repository.delete(&id))
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;
    use crate::credentials::memory::MemoryStore;

    /// Lets a test look at the store the repository writes to.
    struct Shared(Arc<MemoryStore>);

    impl RawStore for Shared {
        fn set(&self, name: &str, value: &str) -> Result<(), String> {
            self.0.set(name, value)
        }
        fn get(&self, name: &str) -> Result<Option<String>, String> {
            self.0.get(name)
        }
        fn delete(&self, name: &str) -> Result<(), String> {
            self.0.delete(name)
        }
    }

    fn setup() -> (Repository<Shared>, Arc<MemoryStore>, PathBuf) {
        let raw = Arc::new(MemoryStore::default());
        let dir = std::env::temp_dir().join(format!("ocr7-models-{}", uuid::Uuid::new_v4()));
        let path = dir.join("models.json");
        (Repository::new(path.clone(), Shared(raw.clone())), raw, path)
    }

    fn input(secret: Value, overrides: Value) -> Value {
        let mut model = json!({
            "name": "Fixture model",
            "url": "https://example.test/ocr",
            "method": "POST",
            "headers": {},
            "body": "{\"image\":\"{{file}}\"}",
            "authorization": { "type": "Bearer", "headerName": "Authorization", "secret": secret },
            "contentType": "application/json",
            "imagePlaceholder": "file",
            "responsePath": "text",
        });
        for (key, value) in overrides.as_object().cloned().unwrap_or_default() {
            model[key] = value;
        }
        model
    }

    fn secret_of(raw: &Arc<MemoryStore>, key: &str) -> Option<String> {
        Credentials::new(Shared(raw.clone())).get(key).unwrap()
    }

    /// A credential store that refuses every write.
    struct Failing;

    impl RawStore for Failing {
        fn set(&self, _name: &str, _value: &str) -> Result<(), String> {
            Err("store is locked".into())
        }
        fn get(&self, _name: &str) -> Result<Option<String>, String> {
            Ok(None)
        }
        fn delete(&self, _name: &str) -> Result<(), String> {
            Ok(())
        }
    }

    #[test]
    fn an_added_model_never_exposes_or_stores_its_credential_in_the_file() {
        let (repository, raw, path) = setup();
        let added = repository.add(&input(json!({ "action": "replace", "value": "top-secret-value" }), json!({}))).unwrap();
        assert_eq!(added.endpoint_host, "example.test");
        assert!(added.has_secret);
        assert!(!fs::read_to_string(&path).unwrap().contains("top-secret-value"));
        let editor = serde_json::to_string(&repository.get(&added.id).unwrap().unwrap()).unwrap();
        assert!(!editor.contains("top-secret-value"));
        assert_eq!(secret_of(&raw, &auth_key(&added.id)).as_deref(), Some("top-secret-value"));
        let listed = serde_json::to_string(&repository.list().unwrap()).unwrap();
        assert!(!listed.contains("example.test/ocr"));
    }

    #[test]
    fn editing_keeps_replaces_and_removes_the_credential() {
        let (repository, raw, _) = setup();
        let id = repository.add(&input(json!({ "action": "replace", "value": "first" }), json!({}))).unwrap().id;

        repository.update(&id, &input(json!({ "action": "keep" }), json!({ "name": "Kept" }))).unwrap();
        assert_eq!(secret_of(&raw, &auth_key(&id)).as_deref(), Some("first"));
        assert_eq!(repository.get(&id).unwrap().unwrap().name, "Kept");

        repository.update(&id, &input(json!({ "action": "replace", "value": "second" }), json!({}))).unwrap();
        assert_eq!(secret_of(&raw, &auth_key(&id)).as_deref(), Some("second"));

        repository.update(&id, &input(json!({ "action": "remove" }), json!({}))).unwrap();
        assert!(!repository.get(&id).unwrap().unwrap().authorization.unwrap().has_secret);
        assert_eq!(secret_of(&raw, &auth_key(&id)), None);
    }

    #[test]
    fn choosing_no_authorization_removes_the_configuration_and_the_credential() {
        let (repository, raw, _) = setup();
        let id = repository.add(&input(json!({ "action": "replace", "value": "first" }), json!({}))).unwrap().id;
        repository.update(&id, &input(json!({ "action": "remove" }), json!({ "authorization": null }))).unwrap();
        assert_eq!(repository.get(&id).unwrap().unwrap().authorization, None);
        assert_eq!(secret_of(&raw, &auth_key(&id)), None);
    }

    #[test]
    fn basic_encoding_and_a_custom_header_survive_an_edit() {
        let (repository, _, _) = setup();
        let basic = |header: &str, encoding: &str, secret: Value| {
            input(json!({ "action": "remove" }), json!({ "authorization": { "type": "Basic", "headerName": header, "valueEncoding": encoding, "secret": secret } }))
        };
        let id = repository.add(&basic("X-Upstream-Authorization", "raw", json!({ "action": "replace", "value": "demo:päss" }))).unwrap().id;
        let stored = repository.get(&id).unwrap().unwrap().authorization.unwrap();
        assert_eq!((stored.header_name.as_str(), stored.value_encoding, stored.has_secret), ("X-Upstream-Authorization", Some(BasicEncoding::Raw), true));
        repository.update(&id, &basic("X-New-Authorization", "base64", json!({ "action": "keep" }))).unwrap();
        let stored = repository.get(&id).unwrap().unwrap().authorization.unwrap();
        assert_eq!((stored.header_name.as_str(), stored.value_encoding, stored.has_secret), ("X-New-Authorization", Some(BasicEncoding::Base64), true));
    }

    #[test]
    fn named_secret_slots_support_keep_replace_remove_and_are_deleted_with_the_model() {
        let (repository, raw, _) = setup();
        let slot = |secret: Value| {
            input(json!({ "action": "remove" }), json!({
                "authorization": null,
                "url": "https://example.test/ocr?key={{secret.API_KEY}}",
                "secrets": [{ "id": "api_key", "label": "Provider API key", "encoding": "bearer", "secret": secret }],
            }))
        };
        let id = repository.add(&slot(json!({ "action": "replace", "value": "named-secret" }))).unwrap().id;
        assert!(repository.get(&id).unwrap().unwrap().secrets[0].has_secret);
        assert_eq!(secret_of(&raw, &slot_key(&id, "API_KEY")).as_deref(), Some("named-secret"));

        repository.update(&id, &slot(json!({ "action": "keep" }))).unwrap();
        assert_eq!(secret_of(&raw, &slot_key(&id, "API_KEY")).as_deref(), Some("named-secret"));
        repository.update(&id, &slot(json!({ "action": "remove" }))).unwrap();
        assert_eq!(secret_of(&raw, &slot_key(&id, "API_KEY")), None);

        repository.update(&id, &slot(json!({ "action": "replace", "value": "again" }))).unwrap();
        repository.delete(&id).unwrap();
        assert_eq!(secret_of(&raw, &slot_key(&id, "API_KEY")), None);
        assert!(repository.list().unwrap().is_empty());
    }

    #[test]
    fn a_new_model_cannot_keep_a_credential_and_unknown_models_are_reported() {
        let (repository, _, _) = setup();
        assert!(repository.add(&input(json!({ "action": "keep" }), json!({}))).is_err());
        assert!(repository.update("model_missing", &input(json!({ "action": "remove" }), json!({}))).is_err());
        assert!(repository.delete("model_missing").is_err());
        assert!(repository.get("../etc").is_err());
    }

    #[test]
    fn a_failed_credential_write_leaves_no_model_behind() {
        let path = std::env::temp_dir().join(format!("ocr7-models-{}", uuid::Uuid::new_v4())).join("models.json");
        let repository = Repository::new(path.clone(), Failing);
        let error = repository.add(&input(json!({ "action": "replace", "value": "x" }), json!({}))).unwrap_err();
        assert_eq!(error, UNAVAILABLE);
        assert!(!path.exists());
    }

    #[test]
    fn the_longest_allowed_credential_round_trips_through_the_store() {
        let (repository, raw, _) = setup();
        let longest = "é".repeat(MAX_HEADER_LENGTH);
        let id = repository.add(&input(json!({ "action": "replace", "value": longest }), json!({}))).unwrap().id;
        assert_eq!(secret_of(&raw, &auth_key(&id)), Some(longest));
    }

    #[test]
    fn a_damaged_or_newer_store_is_reported_and_never_rewritten() {
        let (repository, _, path) = setup();
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, br#"{"schemaVersion":4,"apiModels":[]}"#).unwrap();
        assert!(repository.list().unwrap_err().contains("not supported"));
        fs::write(&path, br#"{"schemaVersion":3,"apiModels":[{"id":"model_x","secrets":null}]}"#).unwrap();
        assert!(repository.list().is_err());
        assert!(repository.add(&input(json!({ "action": "remove" }), json!({}))).is_err());
        assert!(fs::read_to_string(&path).unwrap().contains("\"secrets\":null"));
    }

    #[test]
    fn model_input_rules_match_the_shared_validation() {
        let check = |overrides: Value| validate_model_input(&input(json!({ "action": "remove" }), overrides));
        assert!(check(json!({})).is_ok());
        assert!(check(json!({ "method": "TRACE" })).is_err());
        assert!(check(json!({ "method": "post" })).is_ok());
        assert!(check(json!({ "url": "ftp://example.test" })).is_err());
        assert!(check(json!({ "url": "not a url" })).is_err());
        assert!(check(json!({ "name": "   " })).is_err());
        assert!(check(json!({ "imagePlaceholder": "url" })).is_err());
        assert!(check(json!({ "headers": { "X-A": "line\nbreak" } })).is_err());
        assert!(check(json!({ "headers": { "Bad:Name": "v" } })).is_err());
        assert!(check(json!({ "requestBodyType": "form" })).is_err());
        assert!(check(json!({ "responseFormat": "xml" })).is_err());
    }

    #[test]
    fn credentials_must_use_the_authorization_field_or_a_slot() {
        let check = |overrides: Value| validate_model_input(&input(json!({ "action": "remove" }), overrides));
        assert!(check(json!({ "authorization": null, "headers": { "X-Api-Key": "plain" } })).is_err());
        assert!(check(json!({ "authorization": null, "headers": { "Cookie": "a=b" } })).is_err());
        // A header the authorization field also sets is dropped instead of rejected.
        let model = check(json!({ "headers": { "authorization": "Bearer leaked" } })).unwrap();
        assert!(model.headers.is_empty());
        let slotted = check(json!({
            "authorization": null,
            "headers": { "X-Api-Key": "{{secret.KEY}}" },
            "secrets": [{ "id": "KEY", "label": "Key", "encoding": "raw", "secret": { "action": "remove" } }],
        }));
        assert!(slotted.is_ok());
        assert!(check(json!({ "authorization": null, "headers": { "X-Api-Key": "{{secret.KEY}}" } })).is_err());
    }

    #[test]
    fn secret_slots_and_references_are_checked() {
        let slot = |id: &str| json!({ "id": id, "label": "L", "encoding": "raw", "secret": { "action": "remove" } });
        let check = |secrets: Value, url: &str| validate_model_input(&input(json!({ "action": "remove" }), json!({ "authorization": null, "secrets": secrets, "url": url })));
        assert!(check(json!([slot("api_key")]), "https://e.test/?k={{secret.API_KEY}}").is_ok());
        assert!(check(json!([slot("API_KEY"), slot("api_key")]), "https://e.test/").is_err());
        assert!(check(json!([slot("1BAD")]), "https://e.test/").is_err());
        assert!(check(json!([]), "https://e.test/?k={{secret.MISSING}}").is_err());
        let many: Vec<Value> = (0..21).map(|n| slot(&format!("S{n}"))).collect();
        assert!(check(json!(many), "https://e.test/").is_err());
    }

    #[test]
    fn secret_references_are_found_like_the_shared_pattern() {
        assert_eq!(secret_references("a {{secret.A_1}} b {{secret.B}}"), vec!["A_1", "B"]);
        assert_eq!(secret_references("{{secret.a}} {{secret.}} {{secret.1X}} {{secret.X"), Vec::<String>::new());
        assert_eq!(secret_references("{{secret.A{{secret.B}}"), vec!["B"]);
        assert_eq!(secret_references("é{{secret.É}}{{secret.OK}}"), vec!["OK"]);
    }

    #[test]
    fn request_shapes_and_polling_are_validated() {
        let multipart = |fields: Value| validate_model_input(&input(json!({ "action": "remove" }), json!({ "requestBodyType": "multipart", "multipartFields": fields })));
        let image = json!({ "name": "file", "kind": "image", "value": "" });
        let text = json!({ "name": "lang", "kind": "text", "value": "en" });
        assert!(multipart(json!([image, text])).is_ok());
        assert!(multipart(json!([text])).is_err());
        assert!(multipart(json!([image, image])).is_err());
        assert!(validate_model_input(&input(json!({ "action": "remove" }), json!({ "multipartFields": [image] }))).is_err());

        let poll = |overrides: Value| {
            let mut execution = json!({
                "type": "poll", "operationSource": "header", "operationSelector": "Operation-Location",
                "statusPath": "status", "successValues": ["succeeded"], "failureValues": ["failed"],
                "intervalMs": 1000, "maxAttempts": 10,
            });
            for (key, value) in overrides.as_object().cloned().unwrap_or_default() {
                execution[key] = value;
            }
            validate_model_input(&input(json!({ "action": "remove" }), json!({ "execution": execution })))
        };
        assert!(poll(json!({})).is_ok());
        assert!(poll(json!({ "intervalMs": 100 })).is_err());
        assert!(poll(json!({ "intervalMs": 1000.5 })).is_err());
        assert!(poll(json!({ "maxAttempts": 241 })).is_err());
        assert!(poll(json!({ "successValues": [] })).is_err());
        assert!(poll(json!({ "operationSource": "cookie" })).is_err());
        assert!(validate_model_input(&input(json!({ "action": "remove" }), json!({ "responseFormat": "text", "execution": {
            "type": "poll", "operationSource": "body", "operationSelector": "url", "statusPath": "s",
            "successValues": ["ok"], "failureValues": ["no"], "intervalMs": 500, "maxAttempts": 3 } }))).is_err());
    }

    #[test]
    fn model_ids_follow_the_shared_format() {
        assert!(validate_model_id("model_abc-123_X").is_ok());
        assert!(validate_model_id("model_").is_err());
        assert!(validate_model_id("abc").is_err());
        assert!(validate_model_id(&format!("model_{}", "a".repeat(101))).is_err());
        assert!(validate_model_id("model_a/b").is_err());
    }
}
