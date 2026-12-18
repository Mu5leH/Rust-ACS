/// Constant-time string comparison for authentication secrets.
pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let a = a.as_bytes();
    let b = b.as_bytes();
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Hash a password for storage using SHA-256 with a `sha256:` prefix.
pub fn hash_password(password: &str) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(password.as_bytes());
    let mut out = String::from("sha256:");
    for byte in digest {
        out.push_str(&format!("{:02x}", byte));
    }
    out
}

/// Verify a plaintext password against a stored hash (also accepts legacy plaintext).
pub fn verify_password(password: &str, stored: &str) -> bool {
    if let Some(hex) = stored.strip_prefix("sha256:") {
        let computed = hash_password(password);
        let computed_hex = computed.strip_prefix("sha256:").unwrap_or("");
        constant_time_eq(computed_hex, hex)
    } else {
        constant_time_eq(password, stored)
    }
}
