# Dawwen plan

| File | Contents |
|---|---|
| [00-decisions.md](00-decisions.md) | Decided items (binding) and Open questions for the owner |
| [01-product.md](01-product.md) | Vision, persona, principles, glossary, feature catalog, NFRs |
| [02-architecture.md](02-architecture.md) | Monorepo layout, apps, packages, data model, sync, API, agent runtime, infra, security |
| [03-ai.md](03-ai.md) | Model registry, per-task model choices, speech providers, evals, prompts, cost, safety |
| [04-features.md](04-features.md) | Index of epic specs in [`features/`](features/) |
| [05-roadmap.md](05-roadmap.md) | Milestones, ordering, dependencies, exit criteria |
| [06-quality.md](06-quality.md) | Testing strategy, CI/CD, observability, release, Definition of Done |
| [`reviews/`](reviews/) | Findings from each review cycle and how they were resolved |
| [`research/`](research/) | Snapshots (e.g. the OpenRouter model catalog) |
| [progress.html](progress.html) | Feature/task tracker (generated) |
| [`tools/`](tools/) | `plan_lint.py` checks the plan and regenerates its numbers; `tracker.py` marks tasks as done |

## Conventions (all plan files must follow)

- **IDs are stable.** Epics `E0`…`E9`, features `F<epic>.<n>`, tasks `T<epic>.<feature>-<nn>` (e.g. `T2.3-04`).
  Never renumber; retire with ~~strikethrough~~ and a note.
- **Decisions.** Never resolve a human decision silently. Add it to `00-decisions.md` → Open, with options,
  a recommendation and what it blocks.
- **No invented facts.** Model IDs must exist in `research/openrouter-models-2026-12-18.md`. Library or service
  claims that are uncertain are marked `(verify)` and get a spike task.
- **Sizes:** `S` ≤ 1 day, `M` 2–4 days, `L` 1–2 weeks. Anything larger must be split.
- **Milestones:** `M0`…`M7`, defined in `05-roadmap.md`.

## Feature spec template (each feature in `features/E*.md`)

```markdown
## F2.3 Structured extraction

**Goal.** One sentence.
**User stories.**
- As the owner, I … so that …
**Behavior.** Precise rules, including Egyptian-Arabic specifics, RTL, offline, multi-workspace behavior.
**Data.** Tables/fields touched (names match 02-architecture).
**AI.** Task key(s) from the 03-ai model registry, inputs, outputs (schema), failure handling. "None" if not applicable.
**Edge cases.** Bulleted.
**Acceptance criteria.** Numbered, testable (Given/When/Then style allowed).
**Tests.** Unit / integration / E2E / eval coverage required.
**Dependencies.** Feature IDs.
**Milestone.** M?
**Open questions.** O-IDs added to 00-decisions.md, or "None".

### Tasks
| ID | Task | Size | Depends on | Milestone |
|---|---|---|---|---|
| T2.3-01 | … | M | T2.1-02 | M1 |
```
