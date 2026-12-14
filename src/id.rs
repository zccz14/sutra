use std::collections::HashSet;

use crate::error::{Result, SutraError};

/// Unambiguous lowercase alphabet (excludes 0/o, 1/i/l, u).
const ID_ALPHABET: &[u8] = b"23456789abcdefghjkmnpqrstvwxyz";
const ID_LEN: usize = 6;

pub fn generate_id(existing: &HashSet<String>) -> Result<String> {
    let mut buf = [0u8; ID_LEN];
    for _ in 0..64 {
        getrandom::getrandom(&mut buf)
            .map_err(|e| SutraError::Invalid(format!("failed to generate random id: {e}")))?;
        let candidate: String = buf
            .iter()
            .map(|b| ID_ALPHABET[(*b as usize) % ID_ALPHABET.len()] as char)
            .collect();
        if !existing.contains(&candidate) {
            return Ok(candidate);
        }
    }
    Err(SutraError::Invalid(
        "exhausted retries generating unique contract id".to_string(),
    ))
}

pub fn validate_id(id: &str) -> Result<()> {
    if id.is_empty() || id.len() > 32 {
        return Err(SutraError::Invalid(format!(
            "invalid contract id '{id}': length must be 1..=32"
        )));
    }
    if !id
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return Err(SutraError::Invalid(format!(
            "invalid contract id '{id}': must be lowercase ASCII alphanumeric or '-'"
        )));
    }
    Ok(())
}
