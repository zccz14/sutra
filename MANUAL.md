# Sutra Usage Manual

Sutra binds a **total-order list of isomorphic contracts** (`sutra.json`) to **100% of scoped production source code** via **byte-exact, repository-unique source slices**.

This manual defines the methodology for humans and AI agents maintaining a Sutra-governed repository. Project-specific exclusions and adjudicated exceptions belong in each repository's own docs/contracts, not here.

---

## 1. Core Invariants

1. **Single isomorphic total order (`#A < #B`)**: Every contract — from top-level product axiom to module behavior — lives in one ordered list sorted by `rank`. Earlier contracts strictly outrank later ones. When `#A` and `#B` conflict (`#A < #B`), **`#A` wins**: fix `#B` (and its code), or explicitly revise `#A` with owner approval.
2. **Abstract contracts (`slices: []`)**: High-level axioms, trust boundaries, and non-goals do not need source slices. Place them at the front (`L0`) to govern downstream contracts during async audits.
3. **Byte-exact, globally unique slices + 100% coverage**: Every slice is stored as verbatim UTF-8 bytes without path or line numbers. Across all scoped files, every slice must match **strictly once** (`0` = `missing`, `>1` = `duplicate`), and the union of all matched ranges must cover **100% of non-whitespace bytes**.
4. **Never hand-edit `sutra.json`**: Always mutate via `sutra` CLI with `--rev <6-hex>` CAS optimistic locking. Physical storage stays sorted by random 6-char `id`; logical priority lives in fractional-index `rank`.
5. **Two loops, cleanly separated**:
   - **Fast loop (sync, pure computation, ~50ms in CI)**: `sutra check` enforces slice uniqueness, 100% coverage, and optional line limits. Zero AI.
   - **Slow loop (async, LLM on `sutra export`)**: Feed **only** exported prose (zero source code) to a clean session for comprehension blind tests and structural conflict discovery.

---

## 2. Scope & Line Limits

### What belongs in `scope`
- **Include** all production source that defines system behavior: backend, frontend, shared libraries, schemas/manifests, and thin client shells.
- **Exclude** artifacts that create noise without behavioral contracts: standalone tests (`*test*`, `*_tests.*`, `*.spec.*`), vendored/generated UI primitives (e.g. Shadcn `ui/**`), lockfiles, and build outputs.
- **Inline tests (`#[cfg(test)]`)**: Inline tests inside production files force test boilerplate into `sutra.json` and dilute the contract list. Prefer extracting them into excluded `*_tests.*` files. While still inline, isolate them in the lowest authority layer (`L8`) so they never obscure core architecture.

### Configure `limits` to prevent giant slices
Without line limits, agents drift into attaching one whole file per contract, turning `sutra.json` into a useless file directory. Set project-level limits early:

```sh
sutra limits set --max-slice-lines 500 --max-entry-lines 500
```

Adjust thresholds per codebase, but keep every contract small enough to describe one cohesive behavioral unit.

---

## 3. Writing High-Signal Contracts

### The Anti-Catalog Rule
Write **behavioral invariants, state transitions, boundaries, and failure modes** — never file catalogs or function rosters.

- **Bad (catalog / filename leak)**: `"cloud.rs handles thread CRUD, manual CRUD, and SSE."`
- **Good (behavioral contract)**: `"Deleting a thread cancels any active turn, removes its messages and notes, and rejects deletion while child threads exist."`

Rules of thumb:
- Drop leading filenames (e.g. `foo.rs ...`) unless the path itself is an external contract (such as a route, manifest, or migration).
- State **what must stay true** and **what is forbidden**, not which structs/functions happen to exist today.
- Prefer domain nouns over internal implementation details so contracts remain stable across refactors.

### Multi-Slice Cohesive Grouping
Slices are path-independent and a single contract may hold **multiple slices across multiple files**. When one cohesive behavior spans multiple locations (e.g. wire type + handler, or split helper blocks), attach all relevant slices to **one** contract instead of fracturing a single invariant into meaningless per-file stubs.

### Unique Slice Discipline
If `sutra slice add` or `replace` rejects a slice because it matches `>1` times across scoped files:
- **Expand** the slice to the enclosing semantically unique block (e.g. full function, `impl`, or route block).
- **Never** insert dummy comments or arbitrary whitespace just to make a short slice unique.

### Fast-Loop Repair Workflow (When Code Changes)
1. Run `sutra check` (or `sutra check --json`).
2. Inspect each reported issue (`missing`, `duplicate`, `slice_too_large`, `entry_too_large`) and `uncovered` span — `check` prints the exact `id` and current `rev`.
3. If behavior changed, update prose first: `sutra edit <id> --rev <rev> --text "..."`.
4. Refresh slices: `sutra slice replace <id> --rev <rev> <index> <path:start-end>`, `slice add`, or `slice rm`.
5. For newly added production code, either attach it to the owning contract or `sutra add` a new contract in its proper authority layer (`--before` / `--after`).
6. Re-run `sutra check` until exit code `0`. Never weaken an earlier abstract contract silently just to get CI green.

---

## 4. Authoritative Total-Order Layering (`rank`)

**Never leave contracts in file-scan or module-scan order.** Module-scan order causes **priority inversion** (e.g. peripheral telemetry or cron jobs ranked ahead of storage schema and auth), breaking `#A < #B` precedence and sharply degrading zero-source comprehension.

Arrange contracts top-down by **authoritative dependency**:

| Layer | Role | Typical Contents |
|---|---|---|
| **L0** | Axioms & Soul (`abstract`) | Core identity, security/trust boundaries, non-goals, explicit exceptions |
| **L1** | Foundation & Core Contracts | Bootstrap, storage/schema, auth/identity, core wire protocol, tool/API catalog |
| **L2** | Primary Execution Engine | Main domain loop, state machine, compilation/compaction/scheduling core |
| **L3** | Domain Primitives | First-class features built directly on L1/L2 |
| **L4** | Edge, Bridges & Sharing | Workers, relays, webhooks, external integrations, sharing boundaries |
| **L5** | Automation & Notifications | Background monitors, scheduled checks, alerting pipelines |
| **L6** | Observability, Metering & Admin | Telemetry, usage accounting, audit logs, admin controls |
| **L7** | Clients & UI | Shared component library → primary app → browser extensions / native shells |
| **L8** | Temporary Inline Tests | Only inline `#[cfg(test)]` blocks not yet moved to excluded test files |

Use `sutra move <id> --rev <rev> (--first | --last | --before <id> | --after <id>)` whenever a new feature is added or a priority inversion is spotted.

---

## 5. Async Slow Loop (Zero-Source Audits)

Run the slow loop after major milestones or before large refactors:

1. Export the pure prose list: `sutra export` (contains order, `id`, slice count, and prose — **no source code**).
2. Pass **only** that exported text into a **clean, isolated LLM session** (no source files, no extra project manuals) for two audits:

### Audit A — Zero-Source Blind Comprehension Test
Ask the clean session to:
- Reconstruct the system architecture, primary data flows, and trust boundaries from the contracts alone.
- Score comprehension clarity (`1–10`) and list every ambiguity, missing link, filename-catalog entry, or ordering jump.
- Treat low scores or catalog callouts as contract debt; fix with `sutra edit`, `sutra move`, or splitting oversized entries.

### Audit B — Structural Conflict & Coupling Audit
Ask the clean session to surface:
- Pairs `(#A, #B)` where `#A < #B` contradicts or weakens `#A`.
- Cross-stack drift (e.g. duplicate types, split auth verification, inconsistent state rules between backend and clients).
- Priority inversions where a downstream feature sits ahead of the foundation it depends on.

### Conflict Adjudication Rule
For every confirmed conflict `(#A, #B)` with `#A < #B`:
- **Default**: `#A` prevails — change the code and contract `#B` to conform.
- **Exception**: Only if `#A` itself is outdated or over-broad, explicitly revise `#A` (or state an explicit bounded exception at `#A`'s level).
- Never leave silent contradictions unresolved in the list.

---

## 6. CLI Quick Reference

| Command | Purpose |
|---|---|
| `sutra manual [--json]` | Print this built-in usage manual (works without `sutra.json`) |
| `sutra init [--include <glob>...] [--exclude <glob>...]` | Create `sutra.json` |
| `sutra scope show` / `sutra scope set --include ... [--exclude ...]` | Inspect or update scoped file globs |
| `sutra limits show` / `sutra limits set [--max-slice-lines N] [--max-entry-lines N]` | Inspect or configure line limits (`--clear-max-*-lines` to remove) |
| `sutra check [--json]` | Pure-computation CI gate: uniqueness (`== 1`), 100% coverage, limits |
| `sutra uncovered [--json]` | List uncovered `file:start-end` line ranges with previews |
| `sutra list [--json]` | List contracts in logical priority order (`rank` ascending) |
| `sutra show <id> [--json]` | Inspect one contract, its `rev`, and live slice match locations |
| `sutra export [--json]` | Export ordered prose list without slices for slow-loop audits |
| `sutra add (--text <...> \| --stdin) [--first \| --before <id> \| --after <id>]` | Add a contract |
| `sutra edit <id> --rev <rev> (--text <...> \| --stdin)` | Edit contract prose |
| `sutra move <id> --rev <rev> (--first \| --last \| --before <id> \| --after <id>)` | Reorder contract priority |
| `sutra rm <id> --rev <rev>` | Remove a contract |
| `sutra slice add <id> --rev <rev> <spec>...` | Capture exact bytes from `<path>` or `<path:start-end>`, verify unique & limits, attach |
| `sutra slice replace <id> --rev <rev> <index> <spec>` | Replace slice `#index` in place |
| `sutra slice rm <id> --rev <rev> <index>` | Remove slice `#index` |

Global flags: `-C/--dir <PATH>`, `-f/--file <PATH>`, `--json`.  
Exit codes: `0` = success/pass, `1` = `sutra check` violation, `2` = CLI/CAS `--rev`/validation/IO error.
