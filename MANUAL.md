# Sutra Usage Manual

Sutra binds a **total-order list of isomorphic contracts** (`sutra.json`) to **100% of scoped production source code** via **byte-exact, repository-unique source slices**.

This manual defines the maintenance methodology for humans and AI agents governing a Sutra repository. A Sutra is read by **both** machines and humans: if `sutra check` passes but a human cannot bear reading past entry #3, the Sutra is broken at the maintenance level — no reader UI can rescue force-fed prose.

---

## 1. Core Invariants

1. **Single isomorphic total order (`#A < #B`)**: Every contract — from top-level product axiom to module behavior — lives in one ordered list sorted by `rank`. Earlier contracts strictly outrank later ones. When `#A` and `#B` conflict (`#A < #B`), **`#A` wins**: fix `#B` (and its code), or explicitly revise `#A` with owner approval.
2. **Abstract contracts (`slices: []`)**: High-level axioms, failure boundaries, and non-goals do not need source slices. Place them at the front (`L0`) to set the stakes and govern downstream contracts during async audits.
3. **Byte-exact, globally unique slices + 100% coverage**: Every slice is stored as verbatim UTF-8 bytes without path or line numbers. Across all scoped files, every slice must match **strictly once** (`0` = `missing`, `>1` = `duplicate`), and the union of all matched ranges must cover **100% of non-whitespace bytes**.
4. **Never hand-edit `sutra.json`**: Always mutate via `sutra` CLI with `--rev <6-hex>` CAS optimistic locking. Physical storage stays sorted by random 6-char `id`; logical priority lives in fractional-index `rank`.
5. **Two loops, cleanly separated**:
   - **Fast loop (sync, pure computation, ~50ms in CI)**: `sutra check` enforces slice uniqueness, 100% coverage, and optional line limits. Zero AI.
   - **Slow loop (async, LLM on `sutra export`)**: Feed **only** exported prose (zero source code) to a clean session for human-readability (FCB hook/symptom), blind comprehension, and structural conflict audits.

---

## 2. Scope & Line Limits

### What belongs in `scope`
- **Include** all production source that defines system behavior: backend, frontend, shared libraries, schemas/manifests, and thin client shells.
- **Exclude** artifacts that create noise without behavioral contracts: standalone tests (`*test*`, `*_tests.*`, `*.spec.*`), vendored/generated UI primitives (e.g. Shadcn `ui/**`), lockfiles, and build outputs.
- **Inline tests (`#[cfg(test)]`)**: Inline tests inside production files force test boilerplate into `sutra.json` and dilute the contract list. Prefer extracting them into excluded `*_tests.*` files. While still inline, isolate them in the lowest authority layer (`L8`) so they never obscure core architecture.

### Configure `limits` to prevent giant slices
Without line limits, agents drift into attaching one whole file per contract, turning `sutra.json` into a useless file directory and forcing mega-sentences that cram 8 unrelated behaviors into one entry. Set project-level limits early:

```sh
sutra limits set --max-slice-lines 300 --max-entry-lines 400
```

Adjust thresholds per codebase, but keep every contract small enough to express **one failure boundary and one cohesive behavioral unit**.

---

## 3. Writing Contracts Humans Actually Want to Read (FCB-Aligned Maintenance)

### Why most contracts fail humans (The FCB Grid Diagnosis)
The **FCB Grid** (Foote, Cone & Belding Grid) classifies reader attention along two axes: **involvement (high vs. low)** and **mode (think vs. feel)**.

Reading a system's contract list is a **high-involvement** task. Yet most AI-maintained `sutra.json` files jump straight into cold, unmotivated rules ("X is a CLI that...", "Module Y handles A, B, C, D..."). Without a felt **symptom** or **hook**, the reader has no reason to care and no idea what reading further will buy them. That produces **force-fed reading**: an LLM parser scores it 9/10 while a human closes the tab at entry #3.

To fix this at the source, maintain contracts along the **Symptom → Payoff / Hook → Boundary** progression:

### Rule 1 — Open with the Disease and the Payoff (Entries #1–#3)
Never open a Sutra with a dry taxonomy or dictionary definition.
- **Bad (cold definition, zero hook)**:
  `"Sutra is a zero-AI pure-computation CLI and CI gate with no manual approval step."`
- **Good (symptom + payoff + tension)**:
  `"Specs and code drift apart within days: Markdown docs rot silently, while human review or LLM-in-CI checks are slow, expensive, and non-deterministic. Sutra stops drift with a ~50ms zero-AI CI gate that binds 100% of scoped non-whitespace source bytes to explicit contracts — if code changes without its contract, CI fails immediately."`

After reading entries #1–#3, a first-time reader must immediately know:
1. **What hurts without this system** (the real operational or engineering symptom).
2. **What reading on gives them** (which failure classes this design eliminates).
3. **What hard question naturally comes next** (the hook pulling them into entry #4).

### Rule 2 — Prescription Must Name the Symptom (Anti-Catalog & Anti-Dump Rule)
Forbid **both** file catalogs (`foo.rs handles ...`) **and** comma-packed spec dumps (squeezing 6 implementation details into one breathless block without stating what breaks if they are absent).

- **Bad (catalog / filename leak)**:
  `"store.rs handles atomic read/write, id sorting, limits validation, rank sorting, and 6-char SHA-256 --rev CAS locking."`
- **Bad (spec dump, prescription without diagnosis)**:
  `"SQLite runs in WAL mode with 8 connections, 10s busy timeout, foreign keys ON, and tables settings/users/projects/tickets while migrating legacy columns."`
- **Good (symptom → boundary)**:
  `"When two parallel branches edit the same contract list, storing entries in reading order triggers constant Git merge conflicts, and a stale agent context can silently overwrite a teammate's edit. Physical storage therefore sorts strictly by random 6-char ID, logical order lives in an independent fractional-index rank, and every write must present the entry's current 6-hex --rev hash or fail before touching disk."`

Practical rules of thumb:
- **Lead with what breaks, leaks, corrupts, or drifts** whenever stating a non-obvious constraint, then state the invariant that prevents it.
- **One cohesive unit per entry**: target 1–3 crisp sentences. If a single entry needs a long list of semicolons or enumerates 5+ unrelated parameters, split it into distinct contracts.
- **Vary sentence rhythm — forbid formulaic boilerplate**: never stamp every entry with the same mechanical template (e.g., repeating `"If X happens, Y breaks. Therefore Z does..."` 15 times in a row). And never stitch two unrelated "synthetic symptoms" into one opening sentence just to excuse stuffing an entire file into one entry — split the entry instead.
- **Plain, direct engineering prose — zero rhetoric**: never manufacture drama with metaphors, hype, or literary filler. Concrete failure modes (silent overwrites, merge storms, privilege bypasses, phantom 100% coverage) are naturally compelling hooks.
- **Drop leading filenames** (`foo.rs ...`) unless the path itself is an external contract (route, manifest, migration).
- **Calibrate by layer**:
  - `L0`–`L3` (Axioms, Foundation, Core Engine, Domain Primitives): **symptom + boundary is mandatory**. Every entry must make clear why that rule exists.
  - `L4`–`L7` (Adapters, Plumbing, UI): still forbid catalogs and spec dumps; state the concrete failure prevented for every non-trivial constraint, without inventing theatrical pain for trivial glue.

### Rule 3 — Chain Entries by Question → Answer Tension
Keep strict authoritative layering (`L0` → `L8`, Section 4) so `#A < #B` precedence never inverts. **Within each layer**, order entries so that solving `#N` exposes the exact tension or objection that `#N+1` resolves:

- *Example chain*:
  - `#1` Doc-code drift → lock 100% of source bytes into one CI-checked contract file. *(Objection raised: won't line numbers break on every edit, and won't short snippets match everywhere?)*
  - `#2` Line-number pointers rot on every formatting change → match slices by verbatim UTF-8 bytes with global uniqueness (`== 1`) and 100% non-whitespace coverage. *(Objection raised: if every edit hits one shared JSON file, won't parallel branches drown in merge conflicts?)*
  - `#3` Parallel edits to one reading-ordered file collide constantly → decouple physical ID-sorted storage from logical `rank` order and guard every mutation with `--rev` CAS.

When entries chain by tension → resolution, reading top-to-bottom feels like a concise engineering proof rather than an arbitrary checklist.

### Multi-Slice Cohesive Grouping
Slices are path-independent and a single contract may hold **multiple slices across multiple files**. When one cohesive boundary spans multiple locations (e.g. wire type + handler, or CLI subcommand + validation helper), attach all relevant slices to **one** contract instead of fracturing a single invariant into per-file stubs.

### Unique Slice Discipline
If `sutra slice add` or `replace` rejects a slice because it matches `>1` times across scoped files:
- **Expand** the slice to the enclosing semantically unique block (e.g. full function, `impl`, or route block).
- **Never** insert dummy comments or arbitrary whitespace just to make a short slice unique.

### Fast-Loop Repair Workflow (When Code Changes)
1. Run `sutra check` (or `sutra check --json`).
2. Inspect each reported issue (`missing`, `duplicate`, `slice_too_large`, `entry_too_large`) and `uncovered` span — `check` prints the exact `id` and current `rev`.
3. If behavior changed, update prose first — preserving its symptom → boundary clarity: `sutra edit <id> --rev <rev> --text "..."`.
4. Refresh slices: `sutra slice replace <id> --rev <rev> <index> <path:start-end>`, `slice add`, or `slice rm`.
5. For newly added production code, either attach it to the owning contract or `sutra add` a new contract in its proper authority layer (`--before` / `--after`).
6. Re-run `sutra check` until exit code `0`. Never weaken an earlier abstract contract silently just to get CI green.

---

## 4. Authoritative Total-Order Layering (`rank`)

**Never leave contracts in file-scan or module-scan order.** Module-scan order causes **priority inversion** (e.g. peripheral telemetry or CLI wiring ranked ahead of core invariants), breaking `#A < #B` precedence and destroying narrative pull.

Arrange contracts top-down by **authoritative dependency**, and order peers inside each layer by **tension → resolution**:

| Layer | Role | Typical Contents |
|---|---|---|
| **L0** | Axioms, Symptoms & Soul (`abstract`) | Core disease solved, payoff, trust/security boundaries, hard trade-offs, explicit non-goals |
| **L1** | Foundation & Core Contracts | Storage invariants, identity/auth boundaries, core wire protocol, exit/error semantics |
| **L2** | Primary Execution Engine | Main domain loop, state machine, verifier/compiler/scheduler core |
| **L3** | Domain Primitives | First-class operations built directly on L1/L2 |
| **L4** | Edge, Bridges & Sharing | Workers, relays, webhooks, external integrations, sharing boundaries |
| **L5** | Automation & Notifications | Background monitors, scheduled checks, alerting pipelines |
| **L6** | Observability, Metering & Admin | Telemetry, usage accounting, audit logs, admin controls |
| **L7** | Clients & UI | Shared component library → primary app → browser extensions / native shells |
| **L8** | Temporary Inline Tests | Only inline `#[cfg(test)]` blocks not yet moved to excluded test files |

Use `sutra move <id> --rev <rev> (--first | --last | --before <id> | --after <id>)` whenever a new feature is added, a priority inversion appears, or two entries read out of causal order.

---

## 5. Async Slow Loop (Zero-Source Audits)

Run the slow loop after major milestones or before large refactors:

1. Export the pure prose list: `sutra export` (contains order, `id`, slice count, and prose — **no source code**).
2. Pass **only** that exported text into a **clean, isolated LLM session** (no source files, no extra project manuals) for three audits:

### Audit A — Human Readability & FCB Hook/Symptom Audit (Anti-Force-Feeding)
Ask the clean session to read as a **skeptical first-time human engineer** (not an obedient spec parser) and grade:
- **Opening Hook (Entries #1–#3)**: Does entry #1 immediately name a concrete symptom and payoff, or does it open with a cold taxonomy/definition? Would a busy engineer keep reading to #4?
- **Symptom Presence**: Flag every `L0`–`L3` entry (and any non-trivial lower entry) that prescribes a rule without making clear what failure, corruption, or drift occurs without it.
- **Force-Feeding / Boilerplate Detection**: Flag entries that read like file rosters (`foo.rs ...`), comma-stuffed flag/function inventories, mechanical template repetition (`"If ... Therefore ..."` on every line), or synthetic multi-symptom preambles pasted onto unrelated code.
- **Causal Pull**: Flag abrupt topic jumps where `#N+1` does not naturally follow from `#N`'s tension or dependency.
- Score human pull (`1–10`). **An entry list that an LLM parses easily but a human quits by #3 is contract debt** — fix with `sutra edit`, `sutra move`, or splitting bloated entries.

### Audit B — Zero-Source Blind Comprehension Test
Ask the clean session to:
- Reconstruct the system's core problem, architecture, primary data flows, and trust boundaries from the contracts alone.
- Score comprehension clarity (`1–10`) and list every ambiguity, missing link, or undefined term.
- **Guardrail**: Never chase a higher comprehension score by cramming more low-level trivia into single entries. Clarity comes from sharp boundaries and clean splits, not spec dumps.

### Audit C — Structural Conflict & Coupling Audit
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
