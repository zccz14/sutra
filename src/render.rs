use serde::Serialize;

use crate::check::{CheckReport, MatchLocation, SliceIssue, preview_text};

#[derive(Debug, Serialize)]
pub struct ListRow {
    pub order: usize,
    pub id: String,
    pub rev: String,
    pub rank: String,
    pub slices: usize,
    pub summary: String,
}

#[derive(Debug, Serialize)]
pub struct SliceView {
    pub index: usize,
    pub bytes: usize,
    pub lines: usize,
    pub matches: Vec<MatchLocation>,
    pub content: String,
}

#[derive(Debug, Serialize)]
pub struct ShowView {
    pub order: usize,
    pub id: String,
    pub rev: String,
    pub rank: String,
    pub text: String,
    pub slices: Vec<SliceView>,
}

#[derive(Debug, Serialize)]
pub struct ExportRow {
    pub order: usize,
    pub id: String,
    pub rev: String,
    pub slices: usize,
    pub text: String,
}

pub fn print_json<T: Serialize>(value: &T) {
    println!(
        "{}",
        serde_json::to_string_pretty(value).expect("JSON serialization cannot fail")
    );
}

pub fn print_list(rows: &[ListRow]) {
    if rows.is_empty() {
        println!("(no contracts)");
        return;
    }
    for row in rows {
        let tag = if row.slices == 0 {
            "abstract".to_string()
        } else {
            format!("{} slice(s)", row.slices)
        };
        println!(
            "{:>3}. {} [rev:{}] ({})  {}",
            row.order, row.id, row.rev, tag, row.summary
        );
    }
}

pub fn print_show(view: &ShowView) {
    println!(
        "Contract #{}  id={}  rev={}  rank={}",
        view.order, view.id, view.rev, view.rank
    );
    println!();
    println!("{}", view.text);
    if view.slices.is_empty() {
        println!("\nSlices: (none — abstract contract)");
        return;
    }
    println!("\nSlices ({}):", view.slices.len());
    for s in &view.slices {
        let status = match s.matches.len() {
            0 => "MISSING".to_string(),
            1 => format!(
                "{}:{}-{}",
                s.matches[0].path, s.matches[0].start_line, s.matches[0].end_line
            ),
            n => format!("DUPLICATE ({n} matches)"),
        };
        println!(
            "  [{}] {} ({} lines, {} bytes)  {}",
            s.index,
            status,
            s.lines,
            s.bytes,
            preview_text(&s.content)
        );
    }
}

pub fn print_export(rows: &[ExportRow]) {
    for row in rows {
        let tag = if row.slices == 0 {
            "abstract".to_string()
        } else {
            format!("{} slices", row.slices)
        };
        println!("{}. [{} | {}] {}", row.order, row.id, tag, row.text);
    }
}

pub fn print_check_report(report: &CheckReport) {
    let pct = coverage_percent(report.covered_bytes, report.significant_bytes);
    if report.ok {
        println!(
            "OK  {} contract(s) ({} abstract), {} unique slice(s), {} file(s), {:.1}% coverage ({}/{} bytes)",
            report.total_entries,
            report.abstract_entries,
            report.total_slices,
            report.scoped_files,
            pct,
            report.covered_bytes,
            report.significant_bytes,
        );
        return;
    }

    if !report.issues.is_empty() {
        println!("Slice issues ({}):", report.issues.len());
        for issue in &report.issues {
            print_slice_issue(issue);
        }
    }

    if !report.uncovered.is_empty() {
        println!("Uncovered source ranges ({}):", report.uncovered.len());
        for span in &report.uncovered {
            println!(
                "  {}:{}-{}  {}",
                span.path, span.start_line, span.end_line, span.preview
            );
        }
    }

    println!(
        "FAILED  coverage {:.1}% ({}/{} bytes), {} slice issue(s), {} uncovered range(s)",
        pct,
        report.covered_bytes,
        report.significant_bytes,
        report.issues.len(),
        report.uncovered.len(),
    );
}

fn print_slice_issue(issue: &SliceIssue) {
    match issue {
        SliceIssue::Missing {
            entry_id,
            rev,
            slice_index,
            preview,
        } => {
            println!("  MISSING    {entry_id} [rev:{rev}] slice #{slice_index}  {preview}");
        }
        SliceIssue::Duplicate {
            entry_id,
            rev,
            slice_index,
            preview,
            matches,
        } => {
            let locs: Vec<String> = matches
                .iter()
                .map(|m| format!("{}:{}-{}", m.path, m.start_line, m.end_line))
                .collect();
            println!(
                "  DUPLICATE  {entry_id} [rev:{rev}] slice #{slice_index} ({} matches: {})  {preview}",
                matches.len(),
                locs.join(", ")
            );
        }
        SliceIssue::SliceTooLarge {
            entry_id,
            rev,
            slice_index,
            lines,
            limit,
            preview,
        } => {
            println!(
                "  TOO_LARGE  {entry_id} [rev:{rev}] slice #{slice_index} ({lines} lines > limit {limit})  {preview}"
            );
        }
        SliceIssue::EntryTooLarge {
            entry_id,
            rev,
            total_lines,
            limit,
            summary,
        } => {
            println!(
                "  TOO_LARGE  {entry_id} [rev:{rev}] entry total ({total_lines} lines > limit {limit})  {summary}"
            );
        }
    }
}

fn coverage_percent(covered: usize, total: usize) -> f64 {
    if total == 0 {
        100.0
    } else {
        (covered as f64 / total as f64) * 100.0
    }
}
