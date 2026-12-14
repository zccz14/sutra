use std::fs;
use std::path::{Path, PathBuf};

use globset::{Glob, GlobSet, GlobSetBuilder};
use ignore::WalkBuilder;

use crate::error::{Result, SutraError};
use crate::store::Scope;

#[derive(Debug, Clone)]
pub struct ScopedFile {
    pub rel_path: String,
    pub bytes: Vec<u8>,
}

pub fn collect_scoped_files(
    root: &Path,
    store_path: &Path,
    scope: &Scope,
) -> Result<Vec<ScopedFile>> {
    let include_set = build_globset(&scope.include, "include")?;
    let exclude_set = build_globset(&scope.exclude, "exclude")?;
    let canonical_store = fs::canonicalize(store_path).ok();
    let rel_store = normalize_rel_path(root, store_path);

    let mut files = Vec::new();
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .filter_entry(|entry| entry.file_name() != ".git")
        .build();

    for entry in walker {
        let entry = entry.map_err(|err| SutraError::Invalid(format!("walk error: {err}")))?;
        if !entry.file_type().is_some_and(|ft| ft.is_file()) {
            continue;
        }
        let path = entry.path();
        if is_store_file(path, &canonical_store, rel_store.as_deref(), root) {
            continue;
        }
        let Some(rel_path) = normalize_rel_path(root, path) else {
            continue;
        };
        if !include_set.is_match(&rel_path) || exclude_set.is_match(&rel_path) {
            continue;
        }
        let bytes = fs::read(path)?;
        files.push(ScopedFile { rel_path, bytes });
    }

    files.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    Ok(files)
}

fn build_globset(patterns: &[String], label: &str) -> Result<GlobSet> {
    let mut builder = GlobSetBuilder::new();
    for pat in patterns {
        let glob = Glob::new(pat)
            .map_err(|err| SutraError::Invalid(format!("invalid {label} glob '{pat}': {err}")))?;
        builder.add(glob);
    }
    builder
        .build()
        .map_err(|err| SutraError::Invalid(format!("failed to compile {label} globs: {err}")))
}

fn normalize_rel_path(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let parts: Vec<&str> = rel
        .components()
        .filter_map(|c| c.as_os_str().to_str())
        .collect();
    if parts.is_empty() {
        return None;
    }
    Some(parts.join("/"))
}

fn is_store_file(
    path: &Path,
    canonical_store: &Option<PathBuf>,
    rel_store: Option<&str>,
    root: &Path,
) -> bool {
    if let (Some(cs), Ok(cp)) = (canonical_store, fs::canonicalize(path))
        && *cs == cp
    {
        return true;
    }
    if let (Some(rs), Some(rp)) = (rel_store, normalize_rel_path(root, path)) {
        return rs == rp;
    }
    false
}
