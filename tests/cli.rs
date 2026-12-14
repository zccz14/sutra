use std::fs;
use std::path::Path;
use std::process::{Command, Output};

use serde_json::Value;
use tempfile::TempDir;

fn sutra_bin() -> &'static str {
    env!("CARGO_BIN_EXE_sutra")
}

fn run_sutra(dir: &Path, args: &[&str]) -> Output {
    Command::new(sutra_bin())
        .arg("-C")
        .arg(dir)
        .args(args)
        .output()
        .expect("failed to execute sutra binary")
}

fn run_json(dir: &Path, args: &[&str]) -> Value {
    let mut full = vec!["--json"];
    full.extend_from_slice(args);
    let out = run_sutra(dir, &full);
    assert!(
        out.status.success(),
        "command {:?} failed: stdout={} stderr={}",
        args,
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr),
    );
    serde_json::from_slice(&out.stdout).expect("stdout must be valid JSON")
}

#[test]
fn end_to_end_total_order_slices_coverage_and_cas() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(
        root.join("src/a.rs"),
        "pub fn alpha() -> i32 {\n    let x = 1;\n    x + 1\n}\n\npub fn beta() -> i32 {\n    let y = 2;\n    y + 2\n}\n",
    )
    .unwrap();

    // 1. Initialize store.
    run_json(root, &["init"]);

    // 2. Add an abstract top-level contract (no slices).
    let c_top = run_json(
        root,
        &[
            "add",
            "--text",
            "High-level invariant: all functions are pure.",
        ],
    );
    let top_id = c_top["id"].as_str().unwrap().to_string();

    // 3. Add concrete contracts and verify logical ordering + file ID sorting.
    let c_beta = run_json(root, &["add", "--text", "beta computes y + 2"]);
    let beta_id = c_beta["id"].as_str().unwrap().to_string();
    let beta_rev = c_beta["rev"].as_str().unwrap().to_string();

    let c_alpha = run_json(
        root,
        &[
            "add",
            "--before",
            &beta_id,
            "--text",
            "alpha computes x + 1",
        ],
    );
    let alpha_id = c_alpha["id"].as_str().unwrap().to_string();
    let alpha_rev = c_alpha["rev"].as_str().unwrap().to_string();

    let list = run_json(root, &["list"]);
    let ids_in_order: Vec<&str> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["id"].as_str().unwrap())
        .collect();
    assert_eq!(
        ids_in_order,
        vec![top_id.as_str(), alpha_id.as_str(), beta_id.as_str()]
    );

    // Verify sutra.json on disk is sorted strictly ascending by `id`.
    let raw: Value =
        serde_json::from_str(&fs::read_to_string(root.join("sutra.json")).unwrap()).unwrap();
    let stored_ids: Vec<&str> = raw["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["id"].as_str().unwrap())
        .collect();
    let mut sorted_ids = stored_ids.clone();
    sorted_ids.sort();
    assert_eq!(stored_ids, sorted_ids);

    // 4. Before slices are attached, check must fail with exit code 1.
    let fail_check = run_sutra(root, &["--json", "check"]);
    assert_eq!(fail_check.status.code(), Some(1));
    let report: Value = serde_json::from_slice(&fail_check.stdout).unwrap();
    assert_eq!(report["ok"], false);
    assert!(!report["uncovered"].as_array().unwrap().is_empty());

    // 5. Attach slices to alpha and beta; top stays abstract (0 slices).
    let added_alpha = run_json(
        root,
        &[
            "slice",
            "add",
            &alpha_id,
            "--rev",
            &alpha_rev,
            "src/a.rs:1-4",
        ],
    );
    let alpha_rev2 = added_alpha["rev"].as_str().unwrap().to_string();
    assert_ne!(alpha_rev, alpha_rev2);

    // Stale rev must be rejected with exit code 2 (CAS optimistic lock).
    let stale = run_sutra(
        root,
        &[
            "edit",
            &alpha_id,
            "--rev",
            &alpha_rev,
            "--text",
            "should fail",
        ],
    );
    assert_eq!(stale.status.code(), Some(2));

    run_json(
        root,
        &["slice", "add", &beta_id, "--rev", &beta_rev, "src/a.rs:6-9"],
    );

    // 6. Now check must pass with 100% coverage and 1 abstract contract.
    let ok_report = run_json(root, &["check"]);
    assert_eq!(ok_report["ok"], true);
    assert_eq!(ok_report["abstract_entries"], 1);
    assert_eq!(ok_report["covered_bytes"], ok_report["significant_bytes"]);

    // 7. Moving a function verbatim to another scoped file still passes check (path-independent).
    fs::write(
        root.join("src/a.rs"),
        "// header comment?\n\npub fn alpha() -> i32 {\n    let x = 1;\n    x + 1\n}\n",
    )
    .unwrap();
    fs::write(
        root.join("src/b.rs"),
        "pub fn beta() -> i32 {\n    let y = 2;\n    y + 2\n}\n",
    )
    .unwrap();
    // Only the new uncovered comment should fail; both slices still uniquely match.
    let after_move = run_sutra(root, &["--json", "check"]);
    assert_eq!(after_move.status.code(), Some(1));
    let move_report: Value = serde_json::from_slice(&after_move.stdout).unwrap();
    assert!(move_report["issues"].as_array().unwrap().is_empty());
    assert_eq!(move_report["uncovered"].as_array().unwrap().len(), 1);
    assert_eq!(move_report["uncovered"][0]["path"], "src/a.rs");
    assert_eq!(move_report["uncovered"][0]["start_line"], 1);

    // Remove the comment: passes again even though beta moved to src/b.rs and blank lines changed.
    fs::write(
        root.join("src/a.rs"),
        "\n\npub fn alpha() -> i32 {\n    let x = 1;\n    x + 1\n}\n",
    )
    .unwrap();
    let ok_after_move = run_json(root, &["check"]);
    assert_eq!(ok_after_move["ok"], true);

    // 8. Editing code breaks byte-exact match; check reports missing slice with entry id + rev.
    fs::write(
        root.join("src/a.rs"),
        "pub fn alpha() -> i32 {\n    let x = 10;\n    x + 1\n}\n",
    )
    .unwrap();
    let broken = run_sutra(root, &["--json", "check"]);
    assert_eq!(broken.status.code(), Some(1));
    let broken_report: Value = serde_json::from_slice(&broken.stdout).unwrap();
    assert_eq!(broken_report["issues"][0]["kind"], "missing");
    assert_eq!(broken_report["issues"][0]["entry_id"], alpha_id);
    let reported_rev = broken_report["issues"][0]["rev"].as_str().unwrap();

    // 9. Repair via `slice replace` using the rev reported by check.
    run_json(
        root,
        &[
            "slice",
            "replace",
            &alpha_id,
            "--rev",
            reported_rev,
            "0",
            "src/a.rs:1-4",
        ],
    );
    let repaired = run_json(root, &["check"]);
    assert_eq!(repaired["ok"], true);

    // 10. Export omits slices and preserves logical order.
    let exported = run_json(root, &["export"]);
    assert_eq!(exported.as_array().unwrap().len(), 3);
    assert!(exported[0].get("slices").is_some());
    assert!(exported[0].get("content").is_none());
}

#[test]
fn rejects_duplicate_short_slices_both_on_add_and_on_check() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(
        root.join("src/dup.rs"),
        "pub fn f1() -> Option<i32> {\n    return None;\n}\n\npub fn f2() -> Option<i32> {\n    return None;\n}\n",
    )
    .unwrap();

    run_json(root, &["init"]);
    let c = run_json(root, &["add", "--text", "returns none"]);
    let id = c["id"].as_str().unwrap();
    let rev = c["rev"].as_str().unwrap();

    // Trying to slice the duplicated line `return None;` must fail immediately.
    let bad = run_sutra(root, &["slice", "add", id, "--rev", rev, "src/dup.rs:2"]);
    assert_eq!(bad.status.code(), Some(2));
    assert!(
        String::from_utf8_lossy(&bad.stderr).contains("not unique"),
        "stderr was: {}",
        String::from_utf8_lossy(&bad.stderr)
    );

    // Slicing whole f1 and f2 succeeds because each function signature is unique.
    let r1 = run_json(
        root,
        &[
            "slice",
            "add",
            id,
            "--rev",
            rev,
            "src/dup.rs:1-3",
            "src/dup.rs:5-7",
        ],
    );
    assert_eq!(r1["slices"], 2);
    let ok = run_json(root, &["check"]);
    assert_eq!(ok["ok"], true);

    // Copy-pasting f1 into a second file makes slice #0 duplicate on check.
    fs::write(
        root.join("src/dup2.rs"),
        "pub fn f1() -> Option<i32> {\n    return None;\n}\n",
    )
    .unwrap();
    let dup_check = run_sutra(root, &["--json", "check"]);
    assert_eq!(dup_check.status.code(), Some(1));
    let report: Value = serde_json::from_slice(&dup_check.stdout).unwrap();
    assert_eq!(report["issues"][0]["kind"], "duplicate");
    assert_eq!(report["issues"][0]["matches"].as_array().unwrap().len(), 2);
}

#[test]
fn move_changes_logical_order_without_changing_ids_or_file_sort() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    run_json(root, &["init"]);

    let a = run_json(root, &["add", "--text", "first"]);
    let b = run_json(root, &["add", "--text", "second"]);
    let c = run_json(root, &["add", "--text", "third"]);

    let a_id = a["id"].as_str().unwrap();
    let b_id = b["id"].as_str().unwrap();
    let c_id = c["id"].as_str().unwrap();
    let c_rev = c["rev"].as_str().unwrap();

    run_json(root, &["move", c_id, "--rev", c_rev, "--first"]);

    let list = run_json(root, &["list"]);
    let order: Vec<&str> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["id"].as_str().unwrap())
        .collect();
    assert_eq!(order, vec![c_id, a_id, b_id]);
}

#[test]
fn enforces_configurable_line_limits_on_slice_and_check() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(
        root.join("src/big.rs"),
        "pub fn one() -> i32 {\n    let a = 1;\n    let b = 2;\n    a + b\n}\n\npub fn two() -> i32 {\n    let c = 3;\n    c + 1\n}\n",
    )
    .unwrap();

    run_json(root, &["init"]);

    // Without limits configured, `limits` is omitted from sutra.json and 5-line slice passes.
    let raw_before: Value =
        serde_json::from_str(&fs::read_to_string(root.join("sutra.json")).unwrap()).unwrap();
    assert!(raw_before.get("limits").is_none());

    let c = run_json(root, &["add", "--text", "covers both functions"]);
    let id = c["id"].as_str().unwrap().to_string();
    let rev = c["rev"].as_str().unwrap().to_string();
    let r = run_json(
        root,
        &[
            "slice",
            "add",
            &id,
            "--rev",
            &rev,
            "src/big.rs:1-5",
            "src/big.rs:7-10",
        ],
    );
    let rev2 = r["rev"].as_str().unwrap().to_string();
    assert_eq!(run_json(root, &["check"])["ok"], true);

    // Configure project-level limits: max_slice_lines=4, max_entry_lines=6.
    let lim = run_json(
        root,
        &[
            "limits",
            "set",
            "--max-slice-lines",
            "4",
            "--max-entry-lines",
            "6",
        ],
    );
    assert_eq!(lim["max_slice_lines"], 4);
    assert_eq!(lim["max_entry_lines"], 6);

    // Existing slices now fail `sutra check` with slice_too_large and entry_too_large.
    let failed = run_sutra(root, &["--json", "check"]);
    assert_eq!(failed.status.code(), Some(1));
    let report: Value = serde_json::from_slice(&failed.stdout).unwrap();
    let kinds: Vec<&str> = report["issues"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["kind"].as_str().unwrap())
        .collect();
    assert!(kinds.contains(&"slice_too_large"));
    assert!(kinds.contains(&"entry_too_large"));
    // Coverage is still accurately calculated (no false uncovered ranges).
    assert!(report["uncovered"].as_array().unwrap().is_empty());

    // Attempting to add an oversized slice is rejected immediately.
    let rejected = run_sutra(
        root,
        &[
            "slice",
            "replace",
            &id,
            "--rev",
            &rev2,
            "0",
            "src/big.rs:1-5",
        ],
    );
    assert_eq!(rejected.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&rejected.stderr).contains("max_slice_lines"));

    // Clearing limits restores clean check.
    run_json(
        root,
        &[
            "limits",
            "set",
            "--clear-max-slice-lines",
            "--clear-max-entry-lines",
        ],
    );
    assert_eq!(run_json(root, &["check"])["ok"], true);
}

#[test]
fn manual_prints_embedded_manual_without_store_file() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    let expected = include_str!("../MANUAL.md");

    // Plain output works in a directory with no sutra.json.
    let plain = run_sutra(root, &["manual"]);
    assert!(
        plain.status.success(),
        "sutra manual failed: stderr={}",
        String::from_utf8_lossy(&plain.stderr)
    );
    assert_eq!(String::from_utf8(plain.stdout).unwrap(), expected);

    // JSON output wraps the exact same manual text.
    let json = run_json(root, &["manual"]);
    assert_eq!(json["manual"].as_str().unwrap(), expected);
}
