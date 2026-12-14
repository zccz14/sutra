use std::io::{self, Read};
use std::path::{Path, PathBuf};

use clap::{Args, Parser, Subcommand};

use crate::check::{count_lines, find_exact_matches, run_check};
use crate::error::{Result, SutraError};
use crate::id::generate_id;
use crate::render::{
    ExportRow, ListRow, ShowView, SliceView, print_check_report, print_export, print_json,
    print_list, print_show,
};
use crate::scope::{ScopedFile, collect_scoped_files};
use crate::slice_spec::extract_slice;
use crate::store::{Entry, Limits, Position, Store};

const MANUAL: &str = include_str!("../MANUAL.md");

#[derive(Debug, Parser)]
#[command(
    name = "sutra",
    version,
    about = "Total-order contract list with byte-exact unique source slices and 100% coverage CI"
)]
pub struct Cli {
    /// Path to the sutra store file (relative to --dir unless absolute).
    #[arg(
        short = 'f',
        long = "file",
        default_value = "sutra.json",
        global = true
    )]
    pub file: PathBuf,

    /// Project root directory.
    #[arg(short = 'C', long = "dir", default_value = ".", global = true)]
    pub dir: PathBuf,

    /// Output machine-readable JSON.
    #[arg(long = "json", global = true)]
    pub json: bool,

    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Subcommand)]
pub enum Command {
    /// Initialize a new sutra store file.
    Init {
        /// Include glob patterns (defaults to `src/**`).
        #[arg(long = "include")]
        include: Vec<String>,
        /// Exclude glob patterns.
        #[arg(long = "exclude")]
        exclude: Vec<String>,
    },
    /// Verify slice uniqueness (match == 1) and 100% non-whitespace coverage.
    Check,
    /// Show source line ranges not yet covered by any contract slice.
    Uncovered,
    /// List contracts in logical priority order (rank ascending, slices omitted).
    List,
    /// Inspect one contract, its rev, and live slice match locations.
    Show { id: String },
    /// Export the ordered prose contract list without slices (for async reconciliation).
    Export,
    /// Add a new contract to the ordered list.
    Add {
        #[command(flatten)]
        text: TextInput,
        #[command(flatten)]
        place: AddPlace,
    },
    /// Edit a contract's prose text (requires --rev).
    Edit {
        id: String,
        #[arg(long)]
        rev: String,
        #[command(flatten)]
        text: TextInput,
    },
    /// Move a contract to a new logical priority position (requires --rev).
    Move {
        id: String,
        #[arg(long)]
        rev: String,
        #[command(flatten)]
        place: MovePlace,
    },
    /// Remove a contract (requires --rev).
    Rm {
        id: String,
        #[arg(long)]
        rev: String,
    },
    /// Manage byte-exact source slices attached to a contract.
    Slice {
        #[command(subcommand)]
        action: SliceAction,
    },
    /// Inspect or update the file coverage scope.
    Scope {
        #[command(subcommand)]
        action: ScopeAction,
    },
    /// Inspect or configure optional project-level line limits.
    Limits {
        #[command(subcommand)]
        action: LimitsAction,
    },
    /// Print the built-in Sutra usage manual (methodology, conventions, and CLI workflow).
    Manual,
}

#[derive(Debug, Args)]
pub struct TextInput {
    /// Contract text.
    #[arg(long, conflicts_with = "stdin")]
    pub text: Option<String>,
    /// Read contract text from stdin.
    #[arg(long, conflicts_with = "text")]
    pub stdin: bool,
}

#[derive(Debug, Args)]
pub struct AddPlace {
    #[arg(long, conflicts_with_all = ["after", "first"])]
    pub before: Option<String>,
    #[arg(long, conflicts_with_all = ["before", "first"])]
    pub after: Option<String>,
    #[arg(long, conflicts_with_all = ["before", "after"])]
    pub first: bool,
}

#[derive(Debug, Args)]
pub struct MovePlace {
    #[arg(long, conflicts_with_all = ["after", "first", "last"])]
    pub before: Option<String>,
    #[arg(long, conflicts_with_all = ["before", "first", "last"])]
    pub after: Option<String>,
    #[arg(long, conflicts_with_all = ["before", "after", "last"])]
    pub first: bool,
    #[arg(long, conflicts_with_all = ["before", "after", "first"])]
    pub last: bool,
}

#[derive(Debug, Subcommand)]
pub enum SliceAction {
    /// Capture exact bytes from `<file>` or `<file:start-end>`, verify unique match, and attach.
    Add {
        id: String,
        #[arg(long)]
        rev: String,
        #[arg(required = true)]
        specs: Vec<String>,
    },
    /// Replace an existing slice by 0-based index with exact bytes from `<file>` or `<file:start-end>`.
    Replace {
        id: String,
        #[arg(long)]
        rev: String,
        index: usize,
        spec: String,
    },
    /// Remove a slice by 0-based index.
    Rm {
        id: String,
        #[arg(long)]
        rev: String,
        index: usize,
    },
}

#[derive(Debug, Subcommand)]
pub enum ScopeAction {
    /// Print current include/exclude globs and matched file count.
    Show,
    /// Replace include/exclude globs.
    Set {
        #[arg(long = "include", required = true)]
        include: Vec<String>,
        #[arg(long = "exclude")]
        exclude: Vec<String>,
    },
}

#[derive(Debug, Subcommand)]
pub enum LimitsAction {
    /// Print configured max_slice_lines / max_entry_lines limits.
    Show,
    /// Set or clear project-level line limits.
    Set {
        #[arg(long = "max-slice-lines", conflicts_with = "clear_max_slice_lines")]
        max_slice_lines: Option<usize>,
        #[arg(long = "clear-max-slice-lines", conflicts_with = "max_slice_lines")]
        clear_max_slice_lines: bool,
        #[arg(long = "max-entry-lines", conflicts_with = "clear_max_entry_lines")]
        max_entry_lines: Option<usize>,
        #[arg(long = "clear-max-entry-lines", conflicts_with = "max_entry_lines")]
        clear_max_entry_lines: bool,
    },
}

pub fn run(cli: Cli) -> Result<()> {
    let root = cli.dir;
    let store_path = resolve_store_path(&root, &cli.file);
    let json = cli.json;

    match cli.command {
        Command::Init { include, exclude } => cmd_init(&store_path, include, exclude, json),
        Command::Check => cmd_check(&root, &store_path, json),
        Command::Uncovered => cmd_uncovered(&root, &store_path, json),
        Command::List => cmd_list(&store_path, json),
        Command::Show { id } => cmd_show(&root, &store_path, &id, json),
        Command::Export => cmd_export(&store_path, json),
        Command::Add { text, place } => cmd_add(&store_path, text, place, json),
        Command::Edit { id, rev, text } => cmd_edit(&store_path, &id, &rev, text, json),
        Command::Move { id, rev, place } => cmd_move(&store_path, &id, &rev, place, json),
        Command::Rm { id, rev } => cmd_rm(&store_path, &id, &rev, json),
        Command::Slice { action } => cmd_slice(&root, &store_path, action, json),
        Command::Scope { action } => cmd_scope(&root, &store_path, action, json),
        Command::Limits { action } => cmd_limits(&store_path, action, json),
        Command::Manual => cmd_manual(json),
    }
}

fn resolve_store_path(root: &Path, file: &Path) -> PathBuf {
    if file.is_absolute() {
        file.to_path_buf()
    } else {
        root.join(file)
    }
}

fn read_text_input(input: &TextInput) -> Result<String> {
    let raw = if input.stdin {
        let mut buf = String::new();
        io::stdin().read_to_string(&mut buf)?;
        buf
    } else if let Some(t) = &input.text {
        t.clone()
    } else {
        return Err(SutraError::Invalid(
            "provide either --text <TEXT> or --stdin".to_string(),
        ));
    };
    let trimmed = raw.trim().to_string();
    if trimmed.is_empty() {
        return Err(SutraError::Invalid(
            "contract text cannot be empty".to_string(),
        ));
    }
    Ok(trimmed)
}

fn cmd_init(
    store_path: &Path,
    include: Vec<String>,
    exclude: Vec<String>,
    json: bool,
) -> Result<()> {
    if store_path.exists() {
        return Err(SutraError::Invalid(format!(
            "store file '{}' already exists",
            store_path.display()
        )));
    }
    let inc = if include.is_empty() {
        vec!["src/**".to_string()]
    } else {
        include
    };
    let mut store = Store::empty(inc, exclude);
    store.save(store_path)?;
    if json {
        print_json(&serde_json::json!({
            "initialized": store_path.display().to_string(),
            "scope": store.scope,
        }));
    } else {
        println!("Initialized {}", store_path.display());
    }
    Ok(())
}

fn cmd_check(root: &Path, store_path: &Path, json: bool) -> Result<()> {
    let store = Store::load(store_path)?;
    let files = collect_scoped_files(root, store_path, &store.scope)?;
    let report = run_check(&store, &files);
    if json {
        print_json(&report);
    } else {
        print_check_report(&report);
    }
    if report.ok {
        Ok(())
    } else {
        Err(SutraError::CheckFailed)
    }
}

fn cmd_uncovered(root: &Path, store_path: &Path, json: bool) -> Result<()> {
    let store = Store::load(store_path)?;
    let files = collect_scoped_files(root, store_path, &store.scope)?;
    let report = run_check(&store, &files);
    if json {
        print_json(&serde_json::json!({
            "scoped_files": report.scoped_files,
            "covered_bytes": report.covered_bytes,
            "significant_bytes": report.significant_bytes,
            "uncovered": report.uncovered,
        }));
        return Ok(());
    }
    if report.uncovered.is_empty() {
        println!(
            "All {} scoped file(s) are 100% covered.",
            report.scoped_files
        );
        return Ok(());
    }
    for span in &report.uncovered {
        println!(
            "{}:{}-{}  {}",
            span.path, span.start_line, span.end_line, span.preview
        );
    }
    Ok(())
}

fn cmd_list(store_path: &Path, json: bool) -> Result<()> {
    let store = Store::load(store_path)?;
    let rows: Vec<ListRow> = store
        .logical_order()
        .into_iter()
        .enumerate()
        .map(|(i, e)| ListRow {
            order: i + 1,
            id: e.id.clone(),
            rev: e.rev(),
            rank: e.rank.clone(),
            slices: e.slices.len(),
            summary: e.summary().to_string(),
        })
        .collect();
    if json {
        print_json(&rows);
    } else {
        print_list(&rows);
    }
    Ok(())
}

fn cmd_show(root: &Path, store_path: &Path, id: &str, json: bool) -> Result<()> {
    let store = Store::load(store_path)?;
    let files = collect_scoped_files(root, store_path, &store.scope)?;
    let ordered = store.logical_order();
    let order = ordered
        .iter()
        .position(|e| e.id == id)
        .ok_or_else(|| SutraError::Invalid(format!("contract '{id}' not found")))?
        + 1;
    let entry = store.find(id)?;
    let slices: Vec<SliceView> = entry
        .slices
        .iter()
        .enumerate()
        .map(|(index, content)| {
            let matches = find_exact_matches(&files, content.as_bytes())
                .into_iter()
                .map(|(_, loc)| loc)
                .collect();
            SliceView {
                index,
                bytes: content.len(),
                lines: count_lines(content),
                matches,
                content: content.clone(),
            }
        })
        .collect();

    let view = ShowView {
        order,
        id: entry.id.clone(),
        rev: entry.rev(),
        rank: entry.rank.clone(),
        text: entry.text.clone(),
        slices,
    };
    if json {
        print_json(&view);
    } else {
        print_show(&view);
    }
    Ok(())
}

fn cmd_export(store_path: &Path, json: bool) -> Result<()> {
    let store = Store::load(store_path)?;
    let rows: Vec<ExportRow> = store
        .logical_order()
        .into_iter()
        .enumerate()
        .map(|(i, e)| ExportRow {
            order: i + 1,
            id: e.id.clone(),
            rev: e.rev(),
            slices: e.slices.len(),
            text: e.text.clone(),
        })
        .collect();
    if json {
        print_json(&rows);
    } else {
        print_export(&rows);
    }
    Ok(())
}

fn cmd_add(store_path: &Path, text_in: TextInput, place: AddPlace, json: bool) -> Result<()> {
    let text = read_text_input(&text_in)?;
    let mut store = Store::load(store_path)?;
    let pos = if place.first {
        Position::First
    } else if let Some(id) = place.before {
        Position::Before(id)
    } else if let Some(id) = place.after {
        Position::After(id)
    } else {
        Position::Last
    };
    let id = generate_id(&store.id_set())?;
    let rank = store.rank_for_position(&pos, None)?;
    let entry = Entry {
        id: id.clone(),
        rank: rank.clone(),
        text,
        slices: Vec::new(),
    };
    let rev = entry.rev();
    store.entries.push(entry);
    store.save(store_path)?;
    if json {
        print_json(&serde_json::json!({ "id": id, "rev": rev, "rank": rank }));
    } else {
        println!("Added {id} [rev:{rev}] (rank:{rank})");
    }
    Ok(())
}

fn cmd_edit(store_path: &Path, id: &str, rev: &str, text_in: TextInput, json: bool) -> Result<()> {
    let text = read_text_input(&text_in)?;
    let mut store = Store::load(store_path)?;
    let entry = store.find_mut_checked(id, rev)?;
    entry.text = text;
    let new_rev = entry.rev();
    store.save(store_path)?;
    if json {
        print_json(&serde_json::json!({ "id": id, "rev": new_rev }));
    } else {
        println!("Updated {id} [rev:{new_rev}]");
    }
    Ok(())
}

fn cmd_move(store_path: &Path, id: &str, rev: &str, place: MovePlace, json: bool) -> Result<()> {
    let pos = if place.first {
        Position::First
    } else if place.last {
        Position::Last
    } else if let Some(anchor) = place.before {
        Position::Before(anchor)
    } else if let Some(anchor) = place.after {
        Position::After(anchor)
    } else {
        return Err(SutraError::Invalid(
            "specify one of --before, --after, --first, or --last".to_string(),
        ));
    };

    let mut store = Store::load(store_path)?;
    let _ = store.find_mut_checked(id, rev)?;
    let new_rank = store.rank_for_position(&pos, Some(id))?;
    let entry = store.find_mut_checked(id, rev)?;
    entry.rank = new_rank.clone();
    let new_rev = entry.rev();
    store.save(store_path)?;
    if json {
        print_json(&serde_json::json!({ "id": id, "rev": new_rev, "rank": new_rank }));
    } else {
        println!("Moved {id} [rev:{new_rev}] (rank:{new_rank})");
    }
    Ok(())
}

fn cmd_rm(store_path: &Path, id: &str, rev: &str, json: bool) -> Result<()> {
    let mut store = Store::load(store_path)?;
    store.remove_checked(id, rev)?;
    store.save(store_path)?;
    if json {
        print_json(&serde_json::json!({ "removed": id }));
    } else {
        println!("Removed {id}");
    }
    Ok(())
}

fn cmd_slice(root: &Path, store_path: &Path, action: SliceAction, json: bool) -> Result<()> {
    let mut store = Store::load(store_path)?;
    let files = collect_scoped_files(root, store_path, &store.scope)?;

    match action {
        SliceAction::Add { id, rev, specs } => {
            let limits = store.limits.clone();
            let mut captured = Vec::with_capacity(specs.len());
            for spec in &specs {
                let slice = extract_slice(root, spec)?;
                ensure_unique_match(&files, &slice, spec)?;
                ensure_slice_limit(&limits, &slice, spec)?;
                captured.push(slice);
            }
            let entry = store.find_mut_checked(&id, &rev)?;
            let existing_lines: usize = entry.slices.iter().map(|s| count_lines(s)).sum();
            let added_lines: usize = captured.iter().map(|s| count_lines(s)).sum();
            ensure_entry_limit(&limits, existing_lines + added_lines, &id)?;
            let added = captured.len();
            entry.slices.extend(captured);
            let total = entry.slices.len();
            let new_rev = entry.rev();
            store.save(store_path)?;
            if json {
                print_json(&serde_json::json!({
                    "id": id,
                    "rev": new_rev,
                    "added": added,
                    "slices": total,
                }));
            } else {
                println!("Added {added} slice(s) to {id} [rev:{new_rev}] (total: {total})");
            }
        }
        SliceAction::Replace {
            id,
            rev,
            index,
            spec,
        } => {
            let limits = store.limits.clone();
            let slice = extract_slice(root, &spec)?;
            ensure_unique_match(&files, &slice, &spec)?;
            ensure_slice_limit(&limits, &slice, &spec)?;
            let entry = store.find_mut_checked(&id, &rev)?;
            if index >= entry.slices.len() {
                return Err(SutraError::Invalid(format!(
                    "slice index {index} out of bounds for contract '{id}' ({} slices)",
                    entry.slices.len()
                )));
            }
            let other_lines: usize = entry
                .slices
                .iter()
                .enumerate()
                .filter(|&(i, _)| i != index)
                .map(|(_, s)| count_lines(s))
                .sum();
            ensure_entry_limit(&limits, other_lines + count_lines(&slice), &id)?;
            entry.slices[index] = slice;
            let new_rev = entry.rev();
            store.save(store_path)?;
            if json {
                print_json(&serde_json::json!({ "id": id, "rev": new_rev, "replaced": index }));
            } else {
                println!("Replaced slice #{index} on {id} [rev:{new_rev}]");
            }
        }
        SliceAction::Rm { id, rev, index } => {
            let entry = store.find_mut_checked(&id, &rev)?;
            if index >= entry.slices.len() {
                return Err(SutraError::Invalid(format!(
                    "slice index {index} out of bounds for contract '{id}' ({} slices)",
                    entry.slices.len()
                )));
            }
            entry.slices.remove(index);
            let new_rev = entry.rev();
            store.save(store_path)?;
            if json {
                print_json(&serde_json::json!({ "id": id, "rev": new_rev, "removed": index }));
            } else {
                println!("Removed slice #{index} from {id} [rev:{new_rev}]");
            }
        }
    }
    Ok(())
}

fn cmd_scope(root: &Path, store_path: &Path, action: ScopeAction, json: bool) -> Result<()> {
    let mut store = Store::load(store_path)?;
    match action {
        ScopeAction::Show => {
            let files = collect_scoped_files(root, store_path, &store.scope)?;
            if json {
                print_json(&serde_json::json!({
                    "scope": store.scope,
                    "files": files.iter().map(|f| &f.rel_path).collect::<Vec<_>>(),
                }));
            } else {
                println!("include: {:?}", store.scope.include);
                println!("exclude: {:?}", store.scope.exclude);
                println!("matched files ({}):", files.len());
                for f in &files {
                    println!("  {}", f.rel_path);
                }
            }
        }
        ScopeAction::Set { include, exclude } => {
            store.scope.include = include;
            store.scope.exclude = exclude;
            let files = collect_scoped_files(root, store_path, &store.scope)?;
            store.save(store_path)?;
            if json {
                print_json(&serde_json::json!({
                    "scope": store.scope,
                    "matched_files": files.len(),
                }));
            } else {
                println!("Updated scope ({} matched files)", files.len());
            }
        }
    }
    Ok(())
}

fn ensure_unique_match(files: &[ScopedFile], slice: &str, spec: &str) -> Result<()> {
    let hits = find_exact_matches(files, slice.as_bytes());
    match hits.len() {
        0 => Err(SutraError::Invalid(format!(
            "slice from '{spec}' matched 0 times across scoped files (is the file inside `scope.include`?)"
        ))),
        1 => Ok(()),
        n => {
            let locs: Vec<String> = hits
                .iter()
                .map(|(_, loc)| format!("{}:{}-{}", loc.path, loc.start_line, loc.end_line))
                .collect();
            Err(SutraError::Invalid(format!(
                "slice from '{spec}' is not unique across scoped files ({n} matches: {}); expand the slice to a semantically unique block",
                locs.join(", ")
            )))
        }
    }
}

fn cmd_limits(store_path: &Path, action: LimitsAction, json: bool) -> Result<()> {
    let mut store = Store::load(store_path)?;
    match action {
        LimitsAction::Show => {
            if json {
                print_json(&store.limits);
            } else {
                println!(
                    "max_slice_lines: {}",
                    store
                        .limits
                        .max_slice_lines
                        .map_or_else(|| "none".to_string(), |n| n.to_string())
                );
                println!(
                    "max_entry_lines: {}",
                    store
                        .limits
                        .max_entry_lines
                        .map_or_else(|| "none".to_string(), |n| n.to_string())
                );
            }
        }
        LimitsAction::Set {
            max_slice_lines,
            clear_max_slice_lines,
            max_entry_lines,
            clear_max_entry_lines,
        } => {
            if max_slice_lines.is_none()
                && !clear_max_slice_lines
                && max_entry_lines.is_none()
                && !clear_max_entry_lines
            {
                return Err(SutraError::Invalid(
                    "provide at least one --max-*-lines or --clear-max-*-lines flag".to_string(),
                ));
            }
            if clear_max_slice_lines {
                store.limits.max_slice_lines = None;
            } else if let Some(n) = max_slice_lines {
                store.limits.max_slice_lines = Some(n);
            }
            if clear_max_entry_lines {
                store.limits.max_entry_lines = None;
            } else if let Some(n) = max_entry_lines {
                store.limits.max_entry_lines = Some(n);
            }
            store.save(store_path)?;
            if json {
                print_json(&store.limits);
            } else {
                println!(
                    "Updated limits (max_slice_lines={}, max_entry_lines={})",
                    store
                        .limits
                        .max_slice_lines
                        .map_or_else(|| "none".to_string(), |n| n.to_string()),
                    store
                        .limits
                        .max_entry_lines
                        .map_or_else(|| "none".to_string(), |n| n.to_string()),
                );
            }
        }
    }
    Ok(())
}

fn ensure_slice_limit(limits: &Limits, slice: &str, spec: &str) -> Result<()> {
    if let Some(limit) = limits.max_slice_lines {
        let lines = count_lines(slice);
        if lines > limit {
            return Err(SutraError::Invalid(format!(
                "slice from '{spec}' has {lines} lines, exceeding limits.max_slice_lines ({limit})"
            )));
        }
    }
    Ok(())
}

fn ensure_entry_limit(limits: &Limits, total_lines: usize, id: &str) -> Result<()> {
    if let Some(limit) = limits.max_entry_lines
        && total_lines > limit
    {
        return Err(SutraError::Invalid(format!(
            "contract '{id}' would total {total_lines} lines, exceeding limits.max_entry_lines ({limit})"
        )));
    }
    Ok(())
}

fn cmd_manual(json: bool) -> Result<()> {
    if json {
        print_json(&serde_json::json!({ "manual": MANUAL }));
    } else {
        print!("{MANUAL}");
    }
    Ok(())
}
