# Sutra

> *Sutra* (Sanskrit: सूत्र) — the thread that strings beads together in order.

Specs and code drift apart within days: Markdown docs rot silently, while human review or LLM-in-CI checks are slow, expensive, and non-deterministic. **Sutra** is a zero-AI, pure-computation CLI and CI gate that binds a **total-order list of isomorphic contracts** to **100% of scoped source code** via **byte-exact, repository-unique source slices**.

<a href="https://sutra.ntnl.io/#/s/zccz14/sutra">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://sutra.ntnl.io/card/zccz14/sutra.svg?theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://sutra.ntnl.io/card/zccz14/sutra.svg?theme=light" />
    <img alt="zccz14/sutra — Sutra Pavilion Card" src="https://sutra.ntnl.io/card/zccz14/sutra.svg" width="800" />
  </picture>
</a>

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

1. **One isomorphic contract list, total order** — every contract in the list can hold any level of abstraction (failure boundary, value trade-off, schema/architecture rule, or module behavior). Earlier contracts take precedence over later ones: whenever two contracts conflict, the later one yields.
2. **Abstract contracts may have empty `slices`** — high-level contracts do not need to map directly to contiguous source code (`slices: []`). They sit near the front of the logical order and govern downstream contracts during async semantic audits (`sutra export`).
3. **Byte-exact, globally unique source slices** — every attached slice is stored verbatim as UTF-8 bytes without tying it to a file path or line numbers. Across all scoped files, every slice must match **strictly once** (`0` = stale/missing, `>1` = ambiguous/duplicated short slice → hard error).
4. **100% non-whitespace coverage** — the union of all matched slice byte ranges must cover 100% of non-whitespace bytes across all scoped files.
5. **Single file, low-conflict Git storage (`sutra.json`)** — `entries` are stored sorted strictly ascending by random 6-char unambiguous `id`, while logical priority order lives in an independent fractional-index `rank` field.
6. **CLI-only workflow with CAS `--rev` guard** — AI agents and developers never hand-edit `sutra.json`. Every mutation requires `--rev <6-hex-hash>` from the latest `check` / `show` / `list` output so stale context cannot accidentally modify the wrong contract.

## Writing Readable Contracts

Passing `sutra check` only proves code coverage — it does not make a Sutra readable to humans. Maintain contracts along an **FCB-aligned high-involvement path (Symptom → Payoff / Hook → Boundary)**:

- **Open with the disease and payoff (Entries #1–#3)**: never start with a cold taxonomy; state what hurts without this system and why reading on pays off.
- **Name the symptom before the prescription**: forbid both file catalogs (`foo.rs handles ...`) and comma-packed spec dumps. Make clear what breaks, leaks, or drifts if a rule is violated.
- **Chain by tension → resolution**: within each authority layer (`L0`–`L8`), order entries so solving `#N` naturally raises the question `#N+1` answers.
- **Audit for humans, not just LLMs**: run all three slow-loop audits in `sutra manual` — Human Readability (FCB hook/symptom), Zero-Source Blind Comprehension, and Structural Conflict.

Run `sutra manual` (or read [`MANUAL.md`](./MANUAL.md)) for the full authoring methodology and audit rubric.

## Quick Start

```bash
# 1. Initialize sutra.json (defaults to scope include: ["src/**"])
sutra init

# 2. Configure line limits early to prevent whole-file catalog contracts
sutra limits set --max-slice-lines 300 --max-entry-lines 400

# 3. Add a symptom-first abstract top-level contract (no slices required)
sutra add --text "Line-number pointers rot on every edit, while short text snippets match multiple places and create phantom coverage. Every slice is matched as verbatim UTF-8 bytes and must hit strictly once across scoped files."

# 4. Add a concrete behavioral contract and capture slices from file line ranges
sutra add --text "Silent partial coverage lets unreviewed code sneak into production. Full-repo checking scans every scoped file byte-for-byte, fails on any missing, duplicated, or oversized slice, and reports every uncovered non-whitespace span."
sutra slice add <id> --rev <rev> src/check.rs:106-192

# 5. Run the pure-computation CI gate (exit 0 on pass, exit 1 on violation)
sutra check

# 6. Export the ordered prose contract list (without slices) for async audits
sutra export

# 7. Print the built-in usage manual (FCB methodology, conventions, and slow-loop audits)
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
| `sutra export [--json]` | Dump ordered prose contracts without slices for LLM & human-readability audits |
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
- **Embeddable README cards**: Reference `https://sutra.ntnl.io/card/<owner>/<repo>.svg` (supports `?theme=light|dark&lang=en|zh`) directly in any public repository's README—the Worker analyzes `sutra.json` on demand and caches the rendered card for 24 hours.
