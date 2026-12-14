use crate::error::{Result, SutraError};

/// Base-36 lowercase ASCII alphabet (strictly increasing in UTF-8 byte order).
const ALPHABET: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
const BASE: usize = 36;
const JITTER_LEN: usize = 2;

pub fn validate_rank(rank: &str) -> Result<()> {
    if rank.is_empty() {
        return Err(SutraError::Invalid("rank cannot be empty".to_string()));
    }
    if !rank.bytes().all(|b| digit_of(b).is_some()) {
        return Err(SutraError::Invalid(format!(
            "invalid rank '{rank}': must use [0-9a-z]"
        )));
    }
    if rank.ends_with('0') {
        return Err(SutraError::Invalid(format!(
            "invalid rank '{rank}': cannot end with '0'"
        )));
    }
    Ok(())
}

/// Generates a valid rank strictly between `lower` and `upper` in UTF-8 byte order.
/// Appends random non-zero jitter digits to avoid parallel-branch collisions.
pub fn between(lower: Option<&str>, upper: Option<&str>) -> Result<String> {
    if let Some(lo) = lower {
        validate_rank(lo)?;
    }
    if let Some(hi) = upper {
        validate_rank(hi)?;
    }
    if let (Some(lo), Some(hi)) = (lower, upper)
        && lo >= hi
    {
        return Err(SutraError::Invalid(format!(
            "cannot compute rank between '{lo}' and '{hi}': lower must be < upper"
        )));
    }

    let lo_bytes = lower.map(str::as_bytes).unwrap_or(&[]);
    let mut hi_bound = upper.map(str::as_bytes);
    let mut out = Vec::new();
    let mut idx = 0usize;

    loop {
        let d_lo = lo_bytes.get(idx).and_then(|&b| digit_of(b)).unwrap_or(0);
        let d_hi = match hi_bound {
            Some(hi) => hi.get(idx).and_then(|&b| digit_of(b)).unwrap_or(0),
            None => BASE,
        };

        if d_lo == d_hi {
            out.push(ALPHABET[d_lo]);
            idx += 1;
            continue;
        }

        if d_hi - d_lo > 1 {
            let mid = if hi_bound.is_none() && lower.is_some() {
                (d_lo + 2).min((d_lo + d_hi) / 2).max(d_lo + 1)
            } else {
                (d_lo + d_hi) / 2
            };
            out.push(ALPHABET[mid]);
            append_jitter(&mut out)?;
            break;
        }

        // d_hi - d_lo == 1: push d_lo and drop upper bound so any suffix stays < upper.
        out.push(ALPHABET[d_lo]);
        hi_bound = None;
        idx += 1;
    }

    let rank = String::from_utf8(out).expect("rank alphabet is ASCII");
    debug_assert!(validate_rank(&rank).is_ok());
    debug_assert!(lower.is_none_or(|lo| lo < rank.as_str()));
    debug_assert!(upper.is_none_or(|hi| rank.as_str() < hi));
    Ok(rank)
}

fn digit_of(b: u8) -> Option<usize> {
    match b {
        b'0'..=b'9' => Some((b - b'0') as usize),
        b'a'..=b'z' => Some((b - b'a') as usize + 10),
        _ => None,
    }
}

fn append_jitter(out: &mut Vec<u8>) -> Result<()> {
    let mut buf = [0u8; JITTER_LEN];
    getrandom::getrandom(&mut buf)
        .map_err(|e| SutraError::Invalid(format!("failed to generate rank jitter: {e}")))?;
    // Pick from 1..BASE so the rank never ends with '0'.
    for b in buf {
        let idx = 1 + (b as usize) % (BASE - 1);
        out.push(ALPHABET[idx]);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_strictly_ordered_ranks_across_insertions() {
        let mut ranks = vec![between(None, None).unwrap()];
        for _ in 0..200 {
            let next = between(ranks.last().map(String::as_str), None).unwrap();
            assert!(ranks.last().unwrap() < &next);
            ranks.push(next);
        }
        for _ in 0..200 {
            let first = between(None, Some(ranks[0].as_str())).unwrap();
            assert!(first < ranks[0]);
            ranks.insert(0, first);
        }
        for _ in 0..200 {
            let mid_idx = ranks.len() / 2;
            let mid = between(Some(&ranks[mid_idx - 1]), Some(&ranks[mid_idx])).unwrap();
            assert!(ranks[mid_idx - 1] < mid && mid < ranks[mid_idx]);
            ranks.insert(mid_idx, mid);
        }
        for pair in ranks.windows(2) {
            assert!(pair[0] < pair[1]);
            validate_rank(&pair[0]).unwrap();
        }
        validate_rank(ranks.last().unwrap()).unwrap();
    }
}
