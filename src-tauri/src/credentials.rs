//! Credentials kept in the operating system's store: Windows Credential Manager or the macOS Keychain.
//!
//! One credential can be longer than a single entry allows (Credential Manager holds about 2.5 KB per
//! entry, while a secret slot may be 8192 characters), so a value is split over several entries: the
//! entry `key` holds the number of pieces and the entries `key#0`, `key#1`... hold the pieces.

/// Characters per entry; even all-astral text stays under the 2560-byte limit as UTF-16.
const CHUNK_CHARS: usize = 500;
const MAX_CHUNKS: usize = 20;

/// One named entry in a credential store.
pub trait RawStore {
    fn set(&self, name: &str, value: &str) -> Result<(), String>;
    fn get(&self, name: &str) -> Result<Option<String>, String>;
    /// Deleting an entry that does not exist is not an error.
    fn delete(&self, name: &str) -> Result<(), String>;
}

pub struct Credentials<R: RawStore> {
    raw: R,
}

fn chunk_name(key: &str, index: usize) -> String {
    format!("{key}#{index}")
}

fn split(value: &str) -> Vec<String> {
    let chars: Vec<char> = value.chars().collect();
    chars.chunks(CHUNK_CHARS).map(|piece| piece.iter().collect()).collect()
}

impl<R: RawStore> Credentials<R> {
    pub fn new(raw: R) -> Self {
        Self { raw }
    }

    fn chunk_count(&self, key: &str) -> Result<usize, String> {
        match self.raw.get(key)? {
            None => Ok(0),
            Some(count) => match count.parse::<usize>() {
                Ok(count) if count <= MAX_CHUNKS => Ok(count),
                _ => Err("The saved credential is damaged".into()),
            },
        }
    }

    /// Stores a value, replacing the previous one. The pieces are written before the count, so an
    /// interrupted write leaves the old value readable.
    pub fn set(&self, key: &str, value: &str) -> Result<(), String> {
        let pieces = split(value);
        if pieces.len() > MAX_CHUNKS {
            return Err("The credential is too long".into());
        }
        let previous = self.chunk_count(key).unwrap_or(0);
        for (index, piece) in pieces.iter().enumerate() {
            self.raw.set(&chunk_name(key, index), piece)?;
        }
        self.raw.set(key, &pieces.len().to_string())?;
        for index in pieces.len()..previous {
            self.raw.delete(&chunk_name(key, index))?;
        }
        Ok(())
    }

    /// None when no credential is stored under the key.
    pub fn get(&self, key: &str) -> Result<Option<String>, String> {
        if self.raw.get(key)?.is_none() {
            return Ok(None);
        }
        let mut value = String::new();
        for index in 0..self.chunk_count(key)? {
            let piece = self.raw.get(&chunk_name(key, index))?.ok_or("The saved credential is incomplete")?;
            value.push_str(&piece);
        }
        Ok(Some(value))
    }

    pub fn delete(&self, key: &str) -> Result<(), String> {
        for index in 0..self.chunk_count(key).unwrap_or(MAX_CHUNKS) {
            self.raw.delete(&chunk_name(key, index))?;
        }
        self.raw.delete(key)
    }
}

/// The real store. The service name is the app identifier, so the entries belong to this app.
pub struct OsStore {
    service: String,
}

impl OsStore {
    pub fn new(service: &str) -> Self {
        Self { service: service.to_string() }
    }

    fn entry(&self, name: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(&self.service, name).map_err(|error| error.to_string())
    }
}

impl RawStore for OsStore {
    fn set(&self, name: &str, value: &str) -> Result<(), String> {
        self.entry(name)?.set_password(value).map_err(|error| error.to_string())
    }

    fn get(&self, name: &str) -> Result<Option<String>, String> {
        match self.entry(name)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    fn delete(&self, name: &str) -> Result<(), String> {
        match self.entry(name)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

#[cfg(test)]
pub mod memory {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use super::RawStore;

    /// An in-memory store for tests; it enforces the Credential Manager entry limit.
    #[derive(Default)]
    pub struct MemoryStore {
        pub entries: Mutex<HashMap<String, String>>,
    }

    impl RawStore for MemoryStore {
        fn set(&self, name: &str, value: &str) -> Result<(), String> {
            if value.encode_utf16().count() * 2 > 2560 {
                return Err("entry too large".into());
            }
            self.entries.lock().unwrap().insert(name.into(), value.into());
            Ok(())
        }

        fn get(&self, name: &str) -> Result<Option<String>, String> {
            Ok(self.entries.lock().unwrap().get(name).cloned())
        }

        fn delete(&self, name: &str) -> Result<(), String> {
            self.entries.lock().unwrap().remove(name);
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::memory::MemoryStore;
    use super::*;

    #[test]
    fn stores_a_value_longer_than_one_entry_and_reads_it_back() {
        let credentials = Credentials::new(MemoryStore::default());
        let long = "é𝄞".repeat(4_000); // 8000 characters, several astral
        credentials.set("model_a/auth", &long).unwrap();
        assert_eq!(credentials.get("model_a/auth").unwrap().as_deref(), Some(long.as_str()));
    }

    #[test]
    fn a_shorter_replacement_leaves_no_pieces_behind() {
        let raw = MemoryStore::default();
        let credentials = Credentials::new(raw);
        credentials.set("key", &"a".repeat(2_000)).unwrap();
        credentials.set("key", "short").unwrap();
        assert_eq!(credentials.get("key").unwrap().as_deref(), Some("short"));
        let entries = credentials.raw.entries.lock().unwrap();
        assert_eq!(entries.len(), 2, "the count and one piece: {:?}", entries.keys().collect::<Vec<_>>());
    }

    #[test]
    fn a_missing_or_deleted_credential_reads_as_none() {
        let credentials = Credentials::new(MemoryStore::default());
        assert_eq!(credentials.get("nothing").unwrap(), None);
        credentials.set("key", &"b".repeat(1_200)).unwrap();
        credentials.delete("key").unwrap();
        assert_eq!(credentials.get("key").unwrap(), None);
        assert!(credentials.raw.entries.lock().unwrap().is_empty());
        credentials.delete("key").unwrap();
    }

    #[test]
    fn a_damaged_credential_is_reported_instead_of_returned_partly() {
        let credentials = Credentials::new(MemoryStore::default());
        credentials.set("key", &"c".repeat(1_200)).unwrap();
        credentials.raw.entries.lock().unwrap().remove("key#1");
        assert!(credentials.get("key").is_err());
        credentials.raw.entries.lock().unwrap().insert("key".into(), "999".into());
        assert!(credentials.get("key").is_err());
    }

    #[test]
    fn a_value_beyond_the_piece_limit_is_refused() {
        let credentials = Credentials::new(MemoryStore::default());
        assert!(credentials.set("key", &"d".repeat(CHUNK_CHARS * MAX_CHUNKS + 1)).is_err());
        assert_eq!(credentials.get("key").unwrap(), None);
    }
}
