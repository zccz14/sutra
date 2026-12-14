use std::fs;
use std::path::Path;

use crate::error::{Result, SutraError};

/// Parses `<path>` or `<path>:<start>-<end>` or `<path>:<line>` and extracts exact UTF-8 source bytes.
pub fn extract_slice(root: &Path, spec: &str) -> Result<String> {
    let (rel_path, range) = parse_spec(spec)?;
    let full_path = root.join(rel_path);
    let raw = fs::read(&full_path)
        .map_err(|err| SutraError::Invalid(format!("failed to read '{rel_path}': {err}")))?;
    let text = String::from_utf8(raw)
        .map_err(|_| SutraError::Invalid(format!("file '{rel_path}' is not valid UTF-8")))?;

    let slice = match range {
        None => text,
        Some((start_line, end_line)) => slice_lines(&text, start_line, end_line, rel_path)?,
    };

    if slice.is_empty() {
        return Err(SutraError::Invalid(format!(
            "extracted slice from '{spec}' is empty"
        )));
    }
    Ok(slice)
}

fn parse_spec(spec: &str) -> Result<(&str, Option<(usize, usize)>)> {
    let Some((path, range_str)) = spec.rsplit_once(':') else {
        return Ok((spec, None));
    };
    if path.is_empty() {
        return Err(SutraError::Invalid(format!("invalid slice spec '{spec}'")));
    }
    if let Some((a, b)) = range_str.split_once('-') {
        let start = parse_line_num(a, spec)?;
        let end = parse_line_num(b, spec)?;
        if start > end {
            return Err(SutraError::Invalid(format!(
                "invalid line range in '{spec}': start {start} > end {end}"
            )));
        }
        return Ok((path, Some((start, end))));
    }
    let line = parse_line_num(range_str, spec)?;
    Ok((path, Some((line, line))))
}

fn parse_line_num(raw: &str, spec: &str) -> Result<usize> {
    let n: usize = raw.parse().map_err(|_| {
        SutraError::Invalid(format!(
            "invalid line number '{raw}' in slice spec '{spec}'"
        ))
    })?;
    if n == 0 {
        return Err(SutraError::Invalid(format!(
            "line numbers are 1-based in slice spec '{spec}'"
        )));
    }
    Ok(n)
}

fn slice_lines(text: &str, start_line: usize, end_line: usize, rel_path: &str) -> Result<String> {
    let spans = line_byte_spans(text);
    if start_line > spans.len() || end_line > spans.len() {
        return Err(SutraError::Invalid(format!(
            "line range {start_line}-{end_line} out of bounds for '{rel_path}' ({} lines)",
            spans.len()
        )));
    }
    let start_byte = spans[start_line - 1].0;
    let end_byte = spans[end_line - 1].1;
    Ok(text[start_byte..end_byte].to_string())
}

/// Returns `(start_byte, end_byte_without_eol)` for every 1-based line in `text`.
fn line_byte_spans(text: &str) -> Vec<(usize, usize)> {
    let bytes = text.as_bytes();
    let mut spans = Vec::new();
    let mut line_start = 0usize;
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'\n' {
            let line_end = if i > line_start && bytes[i - 1] == b'\r' {
                i - 1
            } else {
                i
            };
            spans.push((line_start, line_end));
            line_start = i + 1;
        }
        i += 1;
    }
    if line_start < bytes.len() {
        spans.push((line_start, bytes.len()));
    }
    spans
}
