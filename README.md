# Sutra

> *Sutra* (Sanskrit: सूत्र) — the thread that strings beads together in order.

**Sutra** is a zero-AI, pure-computation CLI and CI gate that binds a **total-order list of isomorphic contracts** to **100% of scoped source code** via **byte-exact, repository-unique source slices**.

## Install

Prebuilt binaries (`linux-x86_64`, `linux-arm64`, `macos-arm64`) with SHA-256 verification:

```sh
curl -fsSL https://raw.githubusercontent.com/zccz14/sutra/main/scripts/install.sh | sh
```

Optional overrides:

```sh
# Pin a release tag or custom install directory
SUTRA_VERSION=rolling SUTRA_INSTALL_DIR=~/.local/bin \
  curl -fsSL https://raw.githubusercontent.com/zccz14/sutra/main/scripts/install.sh | sh
```

Or build from source with Cargo:

```sh
cargo install --git https://github.com/zccz14/sutra
```

## Core Model

1. **One isomorphic contract list, total order** — every contract in the list can hold any level of abstraction (value trade-off, concept definition, schema/architecture rule, or module behavior). Earlier contracts take precedence over later ones: whenever two contracts conflict, the later one yields.
2. **Abstract contracts may have empty `slices`** — high-level contracts do not need to map directly to contiguous source code (`slices: []`). They sit near the front of the logical order and govern downstream contracts during async semantic reconciliation (`sutra export`).
3. **Byte-exact, globally unique source slices** — every attached slice is stored verbatim as UTF-8 bytes without tying it to a file path or line numbers. Across all scoped files, every slice must match **strictly once** (`0` = stale/missing, `>1` = ambiguous/duplicated short slice → hard error).
4. **100% non-whitespace coverage** — the union of all matched slice byte ranges must cover 100% of non-whitespace bytes across all scoped files.
5. **Single file, low-conflict Git storage (`sutra.json`)** — `entries` are stored sorted strictly ascending by random 6-char unambiguous `id`, while logical priority order lives in an independent fractional-index `rank` field.
6. **CLI-only workflow with CAS `--rev` guard** — AI agents and developers never hand-edit `sutra.json`. Every mutation requires `--rev <6-hex-hash>` from the latest `check` / `show` / `list` output so stale context cannot accidentally modify the wrong contract.

## Quick Start

```bash
# 1. Initialize sutra.json (defaults to scope include: ["src/**"])
sutra init

# 2. Add an abstract top-level contract (no slices required)
sutra add --text "All slices must match strictly once across scoped files."

# 3. Add a concrete contract and capture slices from file line ranges
sutra add --text "run_check enforces match_count == 1 and 100% non-whitespace coverage."
sutra slice add <id> --rev <rev> src/check.rs:58-120

# 4. Run the pure-computation CI gate (exit 0 on pass, exit 1 on violation)
sutra check

# 5. Export the ordered prose contract list (without slices) for async semantic reconciliation
sutra export

# 6. Print the built-in usage manual (methodology, conventions, and slow-loop audits)
sutra manual
```

## Commands

| Command | Purpose |
|---|---|
| `sutra init [--include <glob>...] [--exclude <glob>...]` | Create `sutra.json` |
| `sutra check [--json]` | CI gate: verify store invariants, slice uniqueness (`== 1`), and 100% coverage |
| `sutra uncovered [--json]` | List uncovered `file:start-end` line ranges with previews |
| `sutra list [--json]` | List contracts in logical priority order (`rank` ascending), slices omitted |
| `sutra show <id> [--json]` | Show full contract text, `rev`, and live slice match locations |
| `sutra export [--json]` | Dump ordered prose contracts without slices for LLM reconciliation |
| `sutra add (--text <...> \| --stdin) [--first \| --before <id> \| --after <id>]` | Add a contract |
| `sutra edit <id> --rev <rev> (--text <...> \| --stdin)` | Edit contract prose |
| `sutra move <id> --rev <rev> (--first \| --last \| --before <id> \| --after <id>)` | Reorder contract |
| `sutra rm <id> --rev <rev>` | Delete a contract |
| `sutra slice add <id> --rev <rev> <spec>...` | Capture exact bytes from `<path>` or `<path:start-end>`, verify unique match, attach |
| `sutra slice replace <id> --rev <rev> <index> <spec>` | Replace a stale slice in place |
| `sutra slice rm <id> --rev <rev> <index>` | Remove a slice |
| `sutra scope show` / `sutra scope set --include <glob>... [--exclude <glob>...]` | Inspect or update file scope |
| `sutra limits show` / `sutra limits set [--max-slice-lines <N>] [--max-entry-lines <N>]` | Inspect or configure optional project-level line limits |
| `sutra manual [--json]` | Print the built-in usage manual (`MANUAL.md`, no `sutra.json` required) |

## Self-Hosting

This repository runs `sutra check` on itself in `.github/workflows/pr-check.yml`, keeping 100% of `src/**` covered by `sutra.json`.

## Sutra Pavilion (藏经阁)

**Sutra Pavilion** (`pavilion/`, live at [https://sutra.ntnl.io](https://sutra.ntnl.io)) is the public registry and immersive reader for GitHub repositories governed by `sutra.json`.

- **Discover & index**: Automatically discovers public GitHub repositories carrying valid Sutra v1 stores, and lets anyone paste `owner/repo` for immediate validation and indexing.
- **Read like a book**: Browse contracts in strict `rank` total order without logging in—abstract axioms highlighted first, byte-exact source slices expanded on demand, and one-click `sutra export` copy for LLM audits.
- **Honest snapshots**: Displays exact repository, branch/commit, file path, and sync time without running source-level CI checks.
