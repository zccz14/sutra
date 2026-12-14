use memchr::memmem;
use serde::Serialize;

use crate::scope::ScopedFile;
use crate::store::Store;

#[derive(Debug, Clone, Serialize)]
pub struct MatchLocation {
    pub path: String,
    pub start_byte: usize,
    pub end_byte: usize,
    pub start_line: usize,
    pub end_line: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SliceIssue {
    Missing {
        entry_id: String,
        rev: String,
        slice_index: usize,
        preview: String,
    },
    Duplicate {
        entry_id: String,
        rev: String,
        slice_index: usize,
        preview: String,
        matches: Vec<MatchLocation>,
    },
    SliceTooLarge {
        entry_id: String,
        rev: String,
        slice_index: usize,
        lines: usize,
        limit: usize,
        preview: String,
    },
    EntryTooLarge {
        entry_id: String,
        rev: String,
        total_lines: usize,
        limit: usize,
        summary: String,
    },
}

pub fn count_lines(s: &str) -> usize {
    s.lines().count().max(1)
}

#[derive(Debug, Clone, Serialize)]
pub struct UncoveredSpan {
    pub path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub preview: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CheckReport {
    pub ok: bool,
    pub scoped_files: usize,
    pub total_entries: usize,
    pub abstract_entries: usize,
    pub total_slices: usize,
    pub covered_bytes: usize,
    pub significant_bytes: usize,
    pub issues: Vec<SliceIssue>,
    pub uncovered: Vec<UncoveredSpan>,
}

/// Finds every exact byte-for-byte occurrence of `needle` across `files` (including overlaps).
pub fn find_exact_matches(files: &[ScopedFile], needle: &[u8]) -> Vec<(usize, MatchLocation)> {
    if needle.is_empty() {
        return Vec::new();
    }
    let finder = memmem::Finder::new(needle);
    let mut hits = Vec::new();
    for (file_idx, file) in files.iter().enumerate() {
        let mut offset = 0usize;
        while offset + needle.len() <= file.bytes.len() {
            let Some(rel) = finder.find(&file.bytes[offset..]) else {
                break;
            };
            let start_byte = offset + rel;
            let end_byte = start_byte + needle.len();
            let (start_line, end_line) = byte_span_to_lines(&file.bytes, start_byte, end_byte);
            hits.push((
                file_idx,
                MatchLocation {
                    path: file.rel_path.clone(),
                    start_byte,
                    end_byte,
                    start_line,
                    end_line,
                },
            ));
            offset = start_byte + 1;
        }
    }
    hits
}

pub fn run_check(store: &Store, files: &[ScopedFile]) -> CheckReport {
    let mut covered: Vec<Vec<bool>> = files.iter().map(|f| vec![false; f.bytes.len()]).collect();
    let mut issues = Vec::new();
    let mut abstract_entries = 0usize;
    let mut total_slices = 0usize;

    for entry in store.logical_order() {
        if entry.slices.is_empty() {
            abstract_entries += 1;
            continue;
        }
        let rev = entry.rev();
        let mut entry_lines = 0usize;
        for (slice_index, slice) in entry.slices.iter().enumerate() {
            total_slices += 1;
            let lines = count_lines(slice);
            entry_lines += lines;
            if let Some(limit) = store.limits.max_slice_lines
                && lines > limit
            {
                issues.push(SliceIssue::SliceTooLarge {
                    entry_id: entry.id.clone(),
                    rev: rev.clone(),
                    slice_index,
                    lines,
                    limit,
                    preview: preview_text(slice),
                });
            }
            let hits = find_exact_matches(files, slice.as_bytes());
            match hits.len() {
                0 => issues.push(SliceIssue::Missing {
                    entry_id: entry.id.clone(),
                    rev: rev.clone(),
                    slice_index,
                    preview: preview_text(slice),
                }),
                1 => {
                    let (file_idx, loc) = &hits[0];
                    covered[*file_idx][loc.start_byte..loc.end_byte].fill(true);
                }
                _ => issues.push(SliceIssue::Duplicate {
                    entry_id: entry.id.clone(),
                    rev: rev.clone(),
                    slice_index,
                    preview: preview_text(slice),
                    matches: hits.into_iter().map(|(_, loc)| loc).collect(),
                }),
            }
        }
        if let Some(limit) = store.limits.max_entry_lines
            && entry_lines > limit
        {
            issues.push(SliceIssue::EntryTooLarge {
                entry_id: entry.id.clone(),
                rev: rev.clone(),
                total_lines: entry_lines,
                limit,
                summary: entry.summary().to_string(),
            });
        }
    }

    let mut covered_bytes = 0usize;
    let mut significant_bytes = 0usize;
    let mut uncovered = Vec::new();

    for (file, cov) in files.iter().zip(covered.iter()) {
        let (file_cov, file_sig, spans) = compute_file_coverage(file, cov);
        covered_bytes += file_cov;
        significant_bytes += file_sig;
        uncovered.extend(spans);
    }

    let ok = issues.is_empty() && uncovered.is_empty();
    CheckReport {
        ok,
        scoped_files: files.len(),
        total_entries: store.entries.len(),
        abstract_entries,
        total_slices,
        covered_bytes,
        significant_bytes,
        issues,
        uncovered,
    }
}

pub fn preview_text(s: &str) -> String {
    let line = s.lines().find(|l| !l.trim().is_empty()).unwrap_or(s).trim();
    let mut out = String::new();
    for ch in line.chars().take(72) {
        out.push(ch);
    }
    if line.chars().count() > 72 {
        out.push_str("...");
    }
    out
}

fn byte_span_to_lines(bytes: &[u8], start: usize, end: usize) -> (usize, usize) {
    let start_line = 1 + bytes[..start].iter().filter(|&&b| b == b'\n').count();
    let end_exclusive = if end > start && bytes[end - 1] == b'\n' {
        end - 1
    } else {
        end
    };
    let end_line = 1 + bytes[..end_exclusive]
        .iter()
        .filter(|&&b| b == b'\n')
        .count();
    (start_line, end_line)
}

fn compute_file_coverage(
    file: &ScopedFile,
    covered: &[bool],
) -> (usize, usize, Vec<UncoveredSpan>) {
    let mut file_cov = 0usize;
    let mut file_sig = 0usize;
    let mut uncovered_lines: Vec<(usize, String)> = Vec::new();

    let mut line_no = 1usize;
    let mut line_start = 0usize;
    while line_start < file.bytes.len() {
        let line_end = file.bytes[line_start..]
            .iter()
            .position(|&b| b == b'\n')
            .map(|rel| line_start + rel + 1)
            .unwrap_or(file.bytes.len());

        let (line_cov, line_sig) = scan_line_bytes(
            &file.bytes[line_start..line_end],
            &covered[line_start..line_end],
        );
        file_cov += line_cov;
        file_sig += line_sig;

        if line_cov < line_sig {
            let preview = String::from_utf8_lossy(&file.bytes[line_start..line_end]);
            uncovered_lines.push((line_no, preview_text(&preview)));
        }

        line_no += 1;
        line_start = line_end;
    }

    let spans = merge_uncovered_lines(&file.rel_path, uncovered_lines);
    (file_cov, file_sig, spans)
}

fn scan_line_bytes(line: &[u8], cov: &[bool]) -> (usize, usize) {
    let mut sig = 0usize;
    let mut hit = 0usize;
    if let Ok(text) = std::str::from_utf8(line) {
        for (byte_idx, ch) in text.char_indices() {
            if ch.is_whitespace() {
                continue;
            }
            let len = ch.len_utf8();
            sig += len;
            hit += cov[byte_idx..byte_idx + len].iter().filter(|&&c| c).count();
        }
    } else {
        for (&b, &c) in line.iter().zip(cov.iter()) {
            if b.is_ascii_whitespace() {
                continue;
            }
            sig += 1;
            if c {
                hit += 1;
            }
        }
    }
    (hit, sig)
}

fn merge_uncovered_lines(path: &str, lines: Vec<(usize, String)>) -> Vec<UncoveredSpan> {
    let mut spans: Vec<UncoveredSpan> = Vec::new();
    for (line_no, preview) in lines {
        if let Some(last) = spans.last_mut()
            && last.end_line + 1 == line_no
        {
            last.end_line = line_no;
            continue;
        }
        spans.push(UncoveredSpan {
            path: path.to_string(),
            start_line: line_no,
            end_line: line_no,
            preview,
        });
    }
    spans
}
