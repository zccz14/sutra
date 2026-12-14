use std::collections::HashSet;
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::{Result, SutraError};
use crate::id::validate_id;
use crate::rank::{between, validate_rank};

pub const STORE_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Scope {
    pub include: Vec<String>,
    #[serde(default)]
    pub exclude: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Limits {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_slice_lines: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_entry_lines: Option<usize>,
}

impl Limits {
    pub fn is_empty(&self) -> bool {
        self.max_slice_lines.is_none() && self.max_entry_lines.is_none()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Entry {
    pub id: String,
    pub rank: String,
    pub text: String,
    #[serde(default)]
    pub slices: Vec<String>,
}

impl Entry {
    /// Deterministic 6-hex-char content hash used as optimistic lock (`--rev`).
    pub fn rev(&self) -> String {
        let mut hasher = Sha256::new();
        hasher.update(b"sutra-entry-v1\0");
        let canonical = serde_json::to_vec(&(&self.id, &self.rank, &self.text, &self.slices))
            .expect("entry serialization cannot fail");
        hasher.update(canonical);
        let digest = hasher.finalize();
        format!("{:02x}{:02x}{:02x}", digest[0], digest[1], digest[2])
    }

    pub fn summary(&self) -> &str {
        self.text.lines().next().unwrap_or("").trim()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Store {
    pub version: u32,
    pub scope: Scope,
    #[serde(default, skip_serializing_if = "Limits::is_empty")]
    pub limits: Limits,
    pub entries: Vec<Entry>,
}

#[derive(Debug, Clone)]
pub enum Position {
    First,
    Last,
    Before(String),
    After(String),
}

impl Store {
    pub fn empty(include: Vec<String>, exclude: Vec<String>) -> Self {
        Self {
            version: STORE_VERSION,
            scope: Scope { include, exclude },
            limits: Limits::default(),
            entries: Vec::new(),
        }
    }

    pub fn load(path: &Path) -> Result<Self> {
        let raw = fs::read_to_string(path).map_err(|err| {
            if err.kind() == std::io::ErrorKind::NotFound {
                SutraError::Invalid(format!(
                    "store file '{}' not found; run `sutra init` first",
                    path.display()
                ))
            } else {
                SutraError::Io(err)
            }
        })?;
        let store: Store = serde_json::from_str(&raw)
            .map_err(|err| SutraError::Invalid(format!("invalid sutra store JSON: {err}")))?;
        store.validate()?;
        Ok(store)
    }

    pub fn save(&mut self, path: &Path) -> Result<()> {
        self.entries.sort_by(|a, b| a.id.cmp(&b.id));
        self.validate()?;
        let mut json = serde_json::to_string_pretty(self)
            .map_err(|err| SutraError::Invalid(format!("failed to serialize store: {err}")))?;
        json.push('\n');

        let parent = path.parent().unwrap_or_else(|| Path::new("."));
        let tmp = parent.join(format!(
            ".{}.tmp.{}",
            path.file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("sutra.json"),
            std::process::id()
        ));
        fs::write(&tmp, json)?;
        fs::rename(&tmp, path)?;
        Ok(())
    }

    pub fn validate(&self) -> Result<()> {
        if self.version != STORE_VERSION {
            return Err(SutraError::Invalid(format!(
                "unsupported sutra version {}, expected {STORE_VERSION}",
                self.version
            )));
        }
        if self.limits.max_slice_lines == Some(0) {
            return Err(SutraError::Invalid(
                "limits.max_slice_lines must be >= 1".to_string(),
            ));
        }
        if self.limits.max_entry_lines == Some(0) {
            return Err(SutraError::Invalid(
                "limits.max_entry_lines must be >= 1".to_string(),
            ));
        }

        let mut seen_ids = HashSet::with_capacity(self.entries.len());
        let mut seen_ranks = HashSet::with_capacity(self.entries.len());
        let mut prev_id: Option<&str> = None;

        for entry in &self.entries {
            validate_id(&entry.id)?;
            validate_rank(&entry.rank)?;
            if !seen_ids.insert(entry.id.as_str()) {
                return Err(SutraError::Invalid(format!(
                    "duplicate contract id '{}'",
                    entry.id
                )));
            }
            if let Some(prev) = prev_id
                && prev >= entry.id.as_str()
            {
                return Err(SutraError::Invalid(format!(
                    "entries must be stored sorted ascending by id ('{prev}' >= '{}')",
                    entry.id
                )));
            }
            prev_id = Some(entry.id.as_str());

            if !seen_ranks.insert(entry.rank.as_str()) {
                return Err(SutraError::Invalid(format!(
                    "duplicate contract rank '{}'",
                    entry.rank
                )));
            }
            if entry.text.trim().is_empty() {
                return Err(SutraError::Invalid(format!(
                    "contract '{}' text cannot be empty",
                    entry.id
                )));
            }
            for (idx, slice) in entry.slices.iter().enumerate() {
                if slice.is_empty() {
                    return Err(SutraError::Invalid(format!(
                        "contract '{}' slice #{idx} cannot be empty",
                        entry.id
                    )));
                }
            }
        }
        Ok(())
    }

    pub fn id_set(&self) -> HashSet<String> {
        self.entries.iter().map(|e| e.id.clone()).collect()
    }

    /// Entries ordered by their logical priority (`rank` ascending).
    pub fn logical_order(&self) -> Vec<&Entry> {
        let mut ordered: Vec<&Entry> = self.entries.iter().collect();
        ordered.sort_by(|a, b| a.rank.cmp(&b.rank));
        ordered
    }

    pub fn find(&self, id: &str) -> Result<&Entry> {
        self.entries
            .iter()
            .find(|e| e.id == id)
            .ok_or_else(|| SutraError::Invalid(format!("contract '{id}' not found")))
    }

    pub fn find_mut_checked(&mut self, id: &str, expected_rev: &str) -> Result<&mut Entry> {
        let entry = self
            .entries
            .iter_mut()
            .find(|e| e.id == id)
            .ok_or_else(|| SutraError::Invalid(format!("contract '{id}' not found")))?;
        let actual = entry.rev();
        if actual != expected_rev {
            return Err(SutraError::Conflict(format!(
                "rev mismatch for contract '{id}': expected '{expected_rev}', actual '{actual}'. Run `sutra show {id}` first."
            )));
        }
        Ok(entry)
    }

    pub fn remove_checked(&mut self, id: &str, expected_rev: &str) -> Result<Entry> {
        let idx = self
            .entries
            .iter()
            .position(|e| e.id == id)
            .ok_or_else(|| SutraError::Invalid(format!("contract '{id}' not found")))?;
        let actual = self.entries[idx].rev();
        if actual != expected_rev {
            return Err(SutraError::Conflict(format!(
                "rev mismatch for contract '{id}': expected '{expected_rev}', actual '{actual}'. Run `sutra show {id}` first."
            )));
        }
        Ok(self.entries.remove(idx))
    }

    /// Computes a new rank at `pos`, ignoring `skip_id` (used when moving an existing entry).
    pub fn rank_for_position(&self, pos: &Position, skip_id: Option<&str>) -> Result<String> {
        let ordered: Vec<&Entry> = self
            .logical_order()
            .into_iter()
            .filter(|e| skip_id.is_none_or(|skip| e.id != skip))
            .collect();

        match pos {
            Position::First => between(None, ordered.first().map(|e| e.rank.as_str())),
            Position::Last => between(ordered.last().map(|e| e.rank.as_str()), None),
            Position::Before(anchor) => {
                let idx = ordered
                    .iter()
                    .position(|e| e.id == *anchor)
                    .ok_or_else(|| {
                        SutraError::Invalid(format!("anchor contract '{anchor}' not found"))
                    })?;
                let lower = idx.checked_sub(1).map(|i| ordered[i].rank.as_str());
                let upper = Some(ordered[idx].rank.as_str());
                between(lower, upper)
            }
            Position::After(anchor) => {
                let idx = ordered
                    .iter()
                    .position(|e| e.id == *anchor)
                    .ok_or_else(|| {
                        SutraError::Invalid(format!("anchor contract '{anchor}' not found"))
                    })?;
                let lower = Some(ordered[idx].rank.as_str());
                let upper = ordered.get(idx + 1).map(|e| e.rank.as_str());
                between(lower, upper)
            }
        }
    }
}
