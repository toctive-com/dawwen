#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Check the plan and keep its generated numbers right (T0.1-11, T0.1-19).

Usage:
  python3 -I docs/plan/tools/plan_lint.py           # rewrite generated tables and progress.html, then check
  python3 -I docs/plan/tools/plan_lint.py --check   # check only (CI): also fails when a generated part is stale
  python3 -I docs/plan/tools/plan_lint.py --ac E4   # only list the acceptance criteria of one epic without a tag

Generated parts:
  04-features.md   totals table, task counts line, "Tasks" and "Size (pts)" of the feature index
  05-roadmap.md    numbers of the milestone summary, critical-path table (between plan-lint markers)
  progress.html    written by build_progress.py

Rules that fail, and rules that only warn, are listed in 06-quality.md section 1 item 6 and in E0 F0.1.
"""
from __future__ import annotations

import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True

import build_progress as bp  # noqa: E402

MILESTONES = [f"M{n}" for n in range(8)]
# Epics whose acceptance criteria are still being tagged (T0.1-13 to T0.1-18): reported, not failed.
UNTAGGED_ALLOWED: frozenset[str] = frozenset()
# A task of these milestones must depend on tasks, not on whole features. Later rows only warn.
STRICT_DEPENDENCIES = {"M0", "M1"}
LONG_SMALL_TASK = 400
# Names that look like a Postgres role but are not one.
NOT_ROLES = {
    "powersync_storage",  # database of the PowerSync bucket storage (02 section 8.1)
    # WhatsApp message templates (E9 F9.5)
    "dawwen_task_request", "dawwen_follow_up", "dawwen_meeting_actions", "dawwen_deadline_change",
    "dawwen_owner_update",
}

FEATURE_ID_RE = re.compile(r"\bF\d+\.\d+\b")
TAG_RE = r"\((M[0-7])(?:, [^()]*)?\)"
AC_START_RE = re.compile(r"^(\d+[a-z]?)\. (.*)$")
OPEN_QUESTION_RE = re.compile(r"\bO-(?:E\d+-\d+|AI-\d+|[ARQ]\d+)\b")
ROLE_RE = re.compile(r"`((?:dawwen|powersync)_[a-z_]+)`")
# A schema change that nobody merged into 02 (section 2.14.4): "(proposed)", "**proposed**", "x; proposed)",
# "proposed `column`", "note for the 02 owner". Plain uses, such as "the proposed items", are no markers.
MARKER_RE = re.compile(
    r"\*proposed\*|\(proposed(?:[):;,]| (?:to|for|in|new)\b)|[;,] proposed\)|\+ proposed\b|\bproposed:? `"
    r"|\bproposed (?:(?:to|for) (?:the )?02|02|schema|route|table|column|field|setting|command|enum|event|index|view)\b"
    r"|\bnotes? (?:for|to) the 02 owner|\bnot yet in 02\b|\b02 (?:owner adds|must add)\b",
    re.IGNORECASE,
)
NUMBER_CELL_RE = re.compile(r"^[\d,]+$")


@dataclass
class Report:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    soft: list[str] = field(default_factory=list)

    def add(self, message: str, fails: bool) -> None:
        (self.errors if fails else self.warnings).append(message)


@dataclass
class Criterion:
    epic: str
    feature: str
    number: str
    line: int
    text: str

    @property
    def name(self) -> str:
        return f"{self.feature}-AC{self.number}"


def milestone(task: dict) -> str:
    """The retired M1a level reads as M1 (D-013)."""
    return task["milestone"][:2]


def points(task: dict) -> int:
    return bp.SIZE_POINTS.get(task["size"], 0)


def live_tasks(epics: list[dict]) -> dict[str, dict]:
    return {t["id"]: t for e in epics for f in e["features"] for t in f["tasks"] if not t["retired"]}


# --- Task rules -----------------------------------------------------------------------------------


def check_dependencies(epics: list[dict], report: Report) -> None:
    live = live_tasks(epics)
    retired = {t["id"] for e in epics for f in e["features"] for t in f["tasks"] if t["retired"]}
    for task in live.values():
        for dep in task["deps"]:
            if dep in retired:
                report.errors.append(f"{task['id']}: depends on retired task {dep}")
            elif dep in live and milestone(live[dep]) > milestone(task):
                report.errors.append(
                    f"{task['id']} ({milestone(task)}): depends on {dep}, which is only done in {milestone(live[dep])}"
                )
        check_dependency_text(task, report)
        if task["size"] == "S" and len(task["title"]) > LONG_SMALL_TASK:
            report.warnings.append(
                f"{task['id']}: size S but the title has {len(task['title'])} characters; is it one day of work?"
            )
    for cycle in find_cycles(live):
        report.errors.append("dependency cycle: " + " -> ".join(cycle))


def check_dependency_text(task: dict, report: Report) -> None:
    """Every part of a 'Depends on' cell names a task, or is marked as a soft feature dependency."""
    text = task["depsText"]
    if text in ("—", ""):
        return
    parts = [p.strip() for p in re.split(r"[,;]", re.sub(r"\([^()]*\)", "", text))]
    for part in parts if any(parts) else [text]:  # a cell that is only a comment is a finding too
        if not part or (bp.TASK_ID_RE.search(part) and not FEATURE_ID_RE.search(part)):
            continue
        if re.fullmatch(r"soft: F\d+\.\d+", part):
            report.soft.append(f"{task['id']}: {part}")
            continue
        kind = "names a feature, not a task" if FEATURE_ID_RE.search(part) else "has no task id"
        is_feature = bool(FEATURE_ID_RE.search(part))
        report.add(
            f"{task['id']} ({milestone(task)}): 'Depends on' part '{part}' {kind}",
            fails=not is_feature or milestone(task) in STRICT_DEPENDENCIES,
        )


def find_cycles(tasks: dict[str, dict]) -> list[list[str]]:
    state: dict[str, int] = {}
    cycles: list[list[str]] = []

    def visit(tid: str, path: list[str]) -> None:
        state[tid] = 1
        for dep in tasks[tid]["deps"]:
            if dep not in tasks:
                continue
            if state.get(dep) == 1:
                cycles.append([*path[path.index(dep):], dep])
            elif dep not in state:
                visit(dep, [*path, dep])
        state[tid] = 2

    for tid in tasks:
        if tid not in state:
            visit(tid, [tid])
    return cycles


def check_proposed_rows(epics: list[dict], features_doc: str, report: Report) -> None:
    """A row of 04 'Proposed tasks' may not also be a live row of an epic."""
    live = live_tasks(epics)
    section = re.search(r"^## Proposed tasks.*?(?=^## |\Z)", features_doc, re.M | re.S)
    for tid in re.findall(r"^\|\s*`(T\d+\.\d+-\d+)`\s*\|", section[0] if section else "", re.M):
        if tid in live:
            report.errors.append(f"04-features.md: proposed task {tid} is already a live row of an epic")


# --- Acceptance criteria --------------------------------------------------------------------------


def criteria(epic: str, text: str) -> list[Criterion]:
    found: list[Criterion] = []
    feature = ""
    inside = False
    for number, line in enumerate(text.splitlines(), 1):
        if m := bp.FEATURE_RE.match(line):
            feature, inside = m[1], False
        elif line.startswith("**Acceptance criteria"):
            inside = True
        elif line.startswith(("#", "|")) or re.match(r"\*\*[A-Z][^*]*\.\*\*", line):
            inside = False
        elif inside and (m := AC_START_RE.match(line)):
            found.append(Criterion(epic, feature, m[1], number, m[2].strip()))
        elif inside and line.strip() and found:
            found[-1].text += " " + line.strip()
    return found


def stray_criteria(text: str) -> list[int]:
    """Lines that look like a tagged criterion but are not in a list that criteria() reads."""
    known = {c.line for c in criteria("", text)}
    return [
        number for number, line in enumerate(text.splitlines(), 1)
        if number not in known and re.match(r"\d+[a-z]?\. " + TAG_RE, line)
    ]


def tags(criterion: Criterion) -> list[str]:
    """A tag counts at the start or the end of a criterion; elsewhere it is prose."""
    start = re.match(TAG_RE, criterion.text)
    end = re.search(TAG_RE + r"\.?$", criterion.text)
    return [m[1] for m in (start, end) if m]


def check_criteria(all_criteria: list[Criterion], file_of: dict[str, str], report: Report) -> None:
    seen: set[str] = set()
    for c in all_criteria:
        where = f"{file_of[c.epic]}:{c.line}: {c.name}"
        if c.name in seen:
            report.errors.append(f"{where} is defined twice")
        seen.add(c.name)
        found = tags(c)
        if not found:
            report.add(f"{where} has no milestone tag", fails=c.epic not in UNTAGGED_ALLOWED)
        elif len(found) > 1:
            report.errors.append(f"{where} has two milestone tags; split it")
    # A gap means that the parser missed a criterion, or that one was deleted instead of retired.
    for feature in sorted({c.feature for c in all_criteria}):
        own = [c for c in all_criteria if c.feature == feature]
        numbers = {int(re.match(r"\d+", c.number)[0]) for c in own}
        missing = sorted(set(range(1, max(numbers) + 1)) - numbers)
        if missing:
            report.errors.append(f"{file_of[own[0].epic]}: {feature} has no acceptance criterion {missing}")


# --- Text rules -----------------------------------------------------------------------------------


def known_questions(decisions: str) -> set[str]:
    """Ids that are open, or that a decision replaced."""
    known: set[str] = set()
    opened = re.search(r"^## Open.*\Z", decisions, re.M | re.S)
    if opened:
        known |= set(OPEN_QUESTION_RE.findall(re.sub(r"<!--.*?-->", "", opened[0], flags=re.S)))
    # The last column of a decision row ("Replaces", "Source" or "Notes") names the questions it settles.
    for row in re.findall(r"^\| D-\d+ \|.*\|$", decisions, re.M):
        known |= set(OPEN_QUESTION_RE.findall(re.split(r"(?<!\\)\|", row)[-2]))
    return known


def known_roles(architecture: str) -> set[str]:
    section = re.search(r"^### 9\.2 .*?(?=^### )", architecture, re.M | re.S)
    return set(re.findall(r"^\s*\| `([a-z_]+)` \|", section[0] if section else "", re.M))


def check_text(docs: dict[str, str], report: Report) -> None:
    """docs: path relative to docs/plan -> text."""
    questions = known_questions(docs.get("00-decisions.md", ""))
    roles = known_roles(docs.get("02-architecture.md", ""))
    for name, text in docs.items():
        is_spec = name.startswith("features/") or name == "03-ai.md"
        for number, line in enumerate(text.splitlines(), 1):
            where = f"{name}:{number}"
            if name != "00-decisions.md":
                for question in sorted(set(OPEN_QUESTION_RE.findall(line)) - questions):
                    report.errors.append(f"{where}: {question} is neither open nor replaced by a decision")
            for role in sorted(set(ROLE_RE.findall(line)) - roles - NOT_ROLES):
                report.errors.append(f"{where}: `{role}` is not a Postgres role of 02 section 9.2")
            if is_spec and MARKER_RE.search(line):
                report.errors.append(f"{where}: open 'Proposed' schema marker (02 section 2.14.4)")


# --- Generated numbers ----------------------------------------------------------------------------


def longest_chain(tasks: dict[str, dict], level: str, inside: bool) -> tuple[int, list[str]]:
    """The heaviest dependency chain that ends in a task of this milestone.

    inside=True counts only links between tasks of the milestone; otherwise the chain starts at the project start.
    Ties go to the chain that sorts first, so the result does not depend on the order of the files.
    """
    best: dict[str, tuple[int, list[str]]] = {}

    def heavier(a: tuple[int, list[str]], b: tuple[int, list[str]]) -> bool:
        return a[0] > b[0] or (a[0] == b[0] and a[1] < b[1])

    def visit(tid: str) -> tuple[int, list[str]]:
        if tid in best:
            return best[tid]
        before: tuple[int, list[str]] = (0, [])
        for dep in tasks[tid]["deps"]:
            if dep in tasks and (not inside or milestone(tasks[dep]) == level):
                candidate = visit(dep)
                if heavier(candidate, before):
                    before = candidate
        best[tid] = (before[0] + points(tasks[tid]), [*before[1], tid])
        return best[tid]

    result: tuple[int, list[str]] = (0, [])
    for tid in sorted(t for t in tasks if milestone(tasks[t]) == level):
        candidate = visit(tid)
        if heavier(candidate, result):
            result = candidate
    return result


def by_milestone(tasks: list[dict]) -> str:
    sums = {m: sum(points(t) for t in tasks if milestone(t) == m) for m in MILESTONES}
    return " · ".join(f"{m} {total}" for m, total in sums.items() if total)


def set_cells(line: str, values: dict[int, str]) -> str:
    """Replace cells of a table row by position, counted from 0 without the outer pipes."""
    cells = re.split(r"(?<!\\)\|", line)
    for position, value in values.items():
        cells[position + 1] = f" {value} "
    return "|".join(cells)


def render_features_doc(text: str, epics: list[dict]) -> str:
    live = list(live_tasks(epics).values())
    epic_rows, feature_rows = {}, {}
    for epic in epics:
        own = [t for f in epic["features"] for t in f["tasks"] if not t["retired"]]
        epic_rows[epic["id"]] = (len(epic["features"]), own)
        for f in epic["features"]:
            feature_rows[f["id"]] = [t for t in f["tasks"] if not t["retired"]]
    out = []
    for line in text.splitlines():
        if (m := re.match(r"\| (E\d+) [^|]*\| \[E\d+-", line)) and m[1] in epic_rows:
            own = epic_rows[m[1]][1]
            line = set_cells(line, {3: f"{len(own):,}", 4: f"{sum(map(points, own)):,}", 5: by_milestone(own)})
        elif line.startswith("| **Total** |"):
            line = set_cells(line, {
                2: f"**{len(feature_rows)}**",
                3: f"**{len(live):,}**",
                4: f"**{sum(map(points, live)):,}**",
                5: by_milestone(live),
            })
        elif line.startswith("Task counts per milestone: "):
            counts = " · ".join(f"{m} {sum(milestone(t) == m for t in live)}" for m in MILESTONES)
            line = re.sub(r"^Task counts per milestone: [^.]*\.", f"Task counts per milestone: {counts}.", line)
        elif (m := re.match(r"\| (F\d+\.\d+) \|", line)) and m[1] in feature_rows:
            cells = [c.strip() for c in re.split(r"(?<!\\)\|", line)[1:-1]]
            # Only the feature index has two number cells here; other tables that start with a feature id stay.
            if len(cells) == 7 and NUMBER_CELL_RE.match(cells[4]) and NUMBER_CELL_RE.match(cells[5]):
                own = feature_rows[m[1]]
                line = set_cells(line, {4: str(len(own)), 5: str(sum(map(points, own)))})
        out.append(line)
    return "\n".join(out) + "\n"


def critical_path_table(tasks: dict[str, dict]) -> str:
    rows = [
        "| Milestone | Longest chain inside the milestone | Points | Points from the project start |",
        "|---|---|---|---|",
    ]
    for level in MILESTONES:
        inside, chain = longest_chain(tasks, level, inside=True)
        total, _ = longest_chain(tasks, level, inside=False)
        path = " → ".join(f"`{tid}`" for tid in chain) or "—"
        rows.append(f"| {level} | {path} | {inside} | {total} |")
    return "\n".join(rows)


CRITICAL_PATH_RE = re.compile(
    r"(<!-- plan-lint:critical-path -->\n).*?(\n<!-- /plan-lint:critical-path -->)", re.S
)


def render_roadmap(text: str, epics: list[dict]) -> str:
    tasks = live_tasks(epics)
    out = []
    in_summary = False
    for line in text.splitlines():
        if line.startswith("## "):
            in_summary = line.startswith("## Milestone summary")
        if in_summary and (m := re.match(r"\| \*\*(M\d)\*\* \|", line)):
            own = [t for t in tasks.values() if milestone(t) == m[1]]
            line = set_cells(line, {
                3: f"{len(own):,}",
                4: f"{sum(map(points, own)):,}",
                5: str(longest_chain(tasks, m[1], inside=True)[0]),
            })
        out.append(line)
    table = critical_path_table(tasks)
    result, count = CRITICAL_PATH_RE.subn(lambda m: f"{m[1]}\n{table}\n{m[2]}", "\n".join(out) + "\n")
    if count != 1:
        raise SystemExit("05-roadmap.md: the plan-lint:critical-path markers are missing")
    return result


# --- Command line ---------------------------------------------------------------------------------


def read_docs() -> dict[str, str]:
    paths = [*sorted(bp.PLAN.glob("0*.md")), *sorted(bp.FEATURES.glob("E*.md"))]
    return {p.relative_to(bp.PLAN).as_posix(): p.read_text(encoding="utf-8") for p in paths}


def lint(epics: list[dict], status: dict, docs: dict[str, str]) -> Report:
    report = Report(errors=bp.check(epics, status))
    check_dependencies(epics, report)
    check_proposed_rows(epics, docs["04-features.md"], report)
    file_of = {e["id"]: e["file"] for e in epics}
    check_criteria([c for e in epics for c in criteria(e["id"], docs[e["file"]])], file_of, report)
    for epic in epics:
        for number in stray_criteria(docs[epic["file"]]):
            report.errors.append(f"{epic['file']}:{number}: criterion outside a list of acceptance criteria")
    check_text(docs, report)
    return report


def main(argv: list[str]) -> int:
    epics = bp.parse()
    docs = read_docs()
    if "--ac" in argv:
        wanted = argv[argv.index("--ac") + 1]
        file = next(e["file"] for e in epics if e["id"] == wanted)
        untagged = [c for c in criteria(wanted, docs[file]) if len(tags(c)) != 1]
        for c in untagged:
            print(f"{file}:{c.line}: {c.name}: {c.text[:90]}")
        print(f"{len(untagged)} acceptance criteria of {wanted} without exactly one tag")
        return 1 if untagged else 0

    status = bp.load_status()
    report = lint(epics, status, docs)
    report.errors += bp.malformed_rows()
    if any(e.startswith("dependency cycle") for e in report.errors):  # chain lengths are undefined
        for error in report.errors:
            print(f"ERROR: {error}", file=sys.stderr)
        return 1
    generated = {
        "04-features.md": render_features_doc(docs["04-features.md"], epics),
        "05-roadmap.md": render_roadmap(docs["05-roadmap.md"], epics),
    }
    stale = [name for name, text in generated.items() if text != docs[name]]
    page = bp.render(epics, status)
    if not bp.OUT.exists() or bp.OUT.read_text(encoding="utf-8") != page:
        stale.append("progress.html")

    if "--check" in argv:
        report.errors += [f"{n}: generated part is stale; run python3 -I docs/plan/tools/plan_lint.py" for n in stale]
    else:
        for name in stale:
            (bp.PLAN / name).write_text(page if name == "progress.html" else generated[name], encoding="utf-8")
            print(f"updated docs/plan/{name}")

    for warning in report.warnings:
        print(f"warning: {warning}")
    for item in report.soft:
        print(f"soft dependency: {item}")
    for error in report.errors:
        print(f"ERROR: {error}", file=sys.stderr)
    live = live_tasks(epics).values()
    print(f"{len(live)} live tasks ({sum(map(points, live))} pts): "
          f"{len(report.errors)} errors, {len(report.warnings)} warnings, {len(report.soft)} soft dependencies")
    return 1 if report.errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
