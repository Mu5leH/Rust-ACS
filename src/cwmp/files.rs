//! ACS-hosted firmware file helpers: safe storage paths and expiring signed
//! download tokens for CPE `Download` / `ScheduleDownload` URLs.

use crate::db::Db;
use base64::Engine as _;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

static FILE_TOKEN_SECRET: OnceLock<String> = OnceLock::new();

pub fn files_dir() -> PathBuf {
    std::env::var("ACS_FILES_DIR")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("acs_files"))
}

pub fn safe_file_name(id: &str) -> String {
    let cleaned: String = id
        .trim()
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | '.') {
                '_'
            } else {
                c
            }
        })
        .collect();
    if cleaned.trim_matches('_').is_empty() {
        "file".to_string()
    } else {
        cleaned
    }
}

pub fn file_path(id: &str) -> PathBuf {
    files_dir().join(safe_file_name(id))
}

pub fn file_token_ttl_secs() -> u64 {
    std::env::var("ACS_FILE_TOKEN_TTL_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .map(|v: u64| v.clamp(60, 7 * 24 * 3600))
        .unwrap_or(3600)
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

fn token_secret(db: &Db) -> String {
    FILE_TOKEN_SECRET
        .get_or_init(|| {
            if let Ok(v) = std::env::var("ACS_FILE_TOKEN_SECRET") {
                let trimmed = v.trim().to_string();
                if !trimmed.is_empty() {
                    return trimmed;
                }
            }
            let settings = db.get_all_settings().unwrap_or_default();
            if let Some(secret) = settings
                .get("acs_file_token_secret")
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
            {
                return secret;
            }
            let generated = format!(
                "{}{}",
                uuid::Uuid::new_v4().simple(),
                uuid::Uuid::new_v4().simple()
            );
            let mut items = HashMap::new();
            items.insert("acs_file_token_secret".to_string(), generated.clone());
            let _ = db.save_settings(&items);
            generated
        })
        .clone()
}

fn sign_payload(secret: &str, payload_b64: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(secret.as_bytes());
    hasher.update(b":");
    hasher.update(payload_b64.as_bytes());
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{:02x}", b))
        .collect()
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn encode_file_token(secret: &str, file_id: &str, expires_at: i64) -> String {
    let payload = format!("{}\n{}", file_id, expires_at);
    let payload_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(payload.as_bytes());
    let sig = sign_payload(secret, &payload_b64);
    format!("{}.{}", payload_b64, sig)
}

pub fn decode_file_token(secret: &str, token: &str, now_unix: i64) -> Option<String> {
    let (payload_b64, sig) = token.trim().split_once('.')?;
    let expected = sign_payload(secret, payload_b64);
    if !constant_time_eq(sig.as_bytes(), expected.as_bytes()) {
        return None;
    }
    let raw = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload_b64)
        .ok()?;
    let text = String::from_utf8(raw).ok()?;
    let (file_id, exp) = text.rsplit_once('\n')?;
    let expires_at: i64 = exp.parse().ok()?;
    if expires_at < now_unix || file_id.trim().is_empty() {
        return None;
    }
    Some(file_id.to_string())
}

pub fn make_file_token(db: &Db, file_id: &str) -> String {
    let secret = token_secret(db);
    let expires_at = unix_now() + file_token_ttl_secs() as i64;
    encode_file_token(&secret, file_id, expires_at)
}

pub fn verify_file_token(db: &Db, token: &str) -> Option<String> {
    let secret = token_secret(db);
    decode_file_token(&secret, token, unix_now())
}

/// Parse a single-range HTTP `Range` header. `Ok(None)` means no Range header
/// was supplied (serve the whole file), `Err(())` means unsatisfiable/invalid.
pub fn parse_byte_range(header: Option<&str>, size: u64) -> Result<Option<(u64, u64)>, ()> {
    let Some(raw) = header.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if raw.len() < 6 || !raw[..6].eq_ignore_ascii_case("bytes=") {
        return Err(());
    }
    let spec = raw[6..].trim();
    if spec.contains(',') {
        return Err(());
    }
    let (start_s, end_s) = spec.split_once('-').ok_or(())?;
    if size == 0 {
        return Err(());
    }
    let (start, end) = if start_s.trim().is_empty() {
        let suffix: u64 = end_s.trim().parse().map_err(|_| ())?;
        if suffix == 0 {
            return Err(());
        }
        (size.saturating_sub(suffix), size - 1)
    } else {
        let start: u64 = start_s.trim().parse().map_err(|_| ())?;
        if start >= size {
            return Err(());
        }
        let end = if end_s.trim().is_empty() {
            size - 1
        } else {
            end_s.trim().parse::<u64>().map_err(|_| ())?.min(size - 1)
        };
        if end < start {
            return Err(());
        }
        (start, end)
    };
    Ok(Some((start, end)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_roundtrip_and_tamper_rejection() {
        let secret = "test-secret";
        let token = encode_file_token(secret, "fw-image.v1.bin", 2_000);
        assert_eq!(
            decode_file_token(secret, &token, 1_000).as_deref(),
            Some("fw-image.v1.bin")
        );
        assert!(decode_file_token(secret, &token, 2_001).is_none());
        assert!(decode_file_token("wrong-secret", &token, 1_000).is_none());
        let tampered = format!("{}x", token);
        assert!(decode_file_token(secret, &tampered, 1_000).is_none());
    }

    #[test]
    fn safe_file_name_blocks_traversal() {
        assert_eq!(safe_file_name("../../etc/passwd"), "______etc_passwd");
        assert_eq!(safe_file_name("fw.bin"), "fw_bin");
        assert_eq!(safe_file_name("   "), "file");
    }

    #[test]
    fn parses_single_byte_ranges() {
        assert_eq!(parse_byte_range(None, 100), Ok(None));
        assert_eq!(parse_byte_range(Some("bytes=0-9"), 100), Ok(Some((0, 9))));
        assert_eq!(parse_byte_range(Some("bytes=10-"), 100), Ok(Some((10, 99))));
        assert_eq!(parse_byte_range(Some("bytes=-20"), 100), Ok(Some((80, 99))));
        assert_eq!(parse_byte_range(Some("bytes=90-200"), 100), Ok(Some((90, 99))));
        assert!(parse_byte_range(Some("bytes=100-"), 100).is_err());
        assert!(parse_byte_range(Some("bytes=0-1,5-6"), 100).is_err());
        assert!(parse_byte_range(Some("items=0-1"), 100).is_err());
    }
}
