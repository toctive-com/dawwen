#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Which acceptance criteria have a test (T0.7-14, 06-quality sections 1.6 and 10.2).

Usage:
  python3 -I docs/plan/tools/ac_coverage.py               # report up to the current milestone
  python3 -I docs/plan/tools/ac_coverage.py --close M0    # before closing M0: fails for each criterion without a test
  python3 -I docs/plan/tools/ac_coverage.py check-pr BASE # fixture files changed since BASE: PR_BODY has the checked box

A criterion is covered by a tag at the start of the title of a test, or by a signed line of a manual checklist:
  TypeScript   test('[F0.5-AC9] a title', ...)    also alone on its line, as after test.each
  Python       [F0.5-AC9] at the start of the docstring
  Rust         /// [F0.5-AC9] The comment above #[test]
  Maestro      name: "[F0.5-AC9] a title"
  docs/qa/checklists/F0.5-offline.md    - [x] [F0.5-AC1] what to do and to see
A file with a skipped test covers nothing: from here it is not visible which of its tests run.

Every run fails for a criterion without a milestone and for a tag of a criterion that does not exist.
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True

import build_progress as bp  # noqa: E402
import plan_lint as pl  # noqa: E402

ROOT = bp.PLAN.parent.parent
TAG_RE = re.compile(r"\[(F\d+\.\d+)-AC(\d+[a-z]?)\]")
# For each kind of test file: what comes before the tag in a title, and what skips a test.
KINDS = [
    (
        re.compile(r"\.(test|spec)\.[cm]?[jt]sx?$"),
        re.compile(r"^\s*((.*\b(test|it|describe)\b.*|\]\s*\))\(\s*)?['\"`]$"),
        re.compile(r"\b(test|it|describe|suite)(\.\w+)*\.(skip|todo|skipIf|runIf|fixme|fails)\b|\bx(it|test|describe)\("),
    ),
    (
        re.compile(r"(^|/)test_[^/]+\.py$"),
        re.compile(r'^\s*"""$'),
        re.compile(r"^\s*@(unittest|pytest\.mark)\.(skip|xfail|expectedFailure)|^\s*(raise unittest\.SkipTest|self\.skipTest)", re.M),
    ),
    (re.compile(r"\.rs$"), re.compile(r"^\s*/// $"), re.compile(r"^\s*#\[ignore", re.M)),
    (re.compile(r"(^|/)\.?maestro/.+\.ya?ml$"), re.compile(r"^\s*name: ['\"]$"), re.compile(r"(?!)")),
]
CHECKLISTS = "docs/qa/checklists/"
CHECK_RE = re.compile(r"^\s*- \[( |x|X)\] ")
# The same files as in tools/scripts/check-fixtures.ts.
FIXTURE_RE = re.compile(r"(^|/)(fixtures|__fixtures__)/|(^|/)fixtures\.[cm]?[jt]s$")
FIXTURE_BOX_RE = re.compile(r"^\s*- \[[xX]\] fixture inputs are synthetic and contain no owner or third-party data", re.M | re.I)


def tagged(files: dict[str, str]) -> tuple[dict[str, set[str]], dict[str, set[str]]]:
    """The criteria with a test or a signed check, and those with a check that nobody signed; each with its files."""
    covered: dict[str, set[str]] = {}
    unsigned: dict[str, set[str]] = {}
    for path, text in files.items():
        title, skipped = next(((title, skipped) for kind, title, skipped in KINDS if kind.search(path)), (None, None))
        if skipped and skipped.search(text):
            continue
        for line in text.splitlines():
            first = TAG_RE.search(line)
            if not first:
                continue
            check = CHECK_RE.match(line) if path.startswith(CHECKLISTS) else None
            if not check and not (title and title.search(line[: first.start()])):
                continue
            target = unsigned if check and check[1] == " " else covered
            for feature, number in TAG_RE.findall(line):
                target.setdefault(f"{feature}-AC{number}", set()).add(path)
    return covered, unsigned


def evidence_files() -> dict[str, str]:
    listed = subprocess.run(
        ["git", "ls-files", "-z"], cwd=ROOT, check=True, capture_output=True, text=True, encoding="utf-8"
    ).stdout.split("\0")
    return {
        path: (ROOT / path).read_text(encoding="utf-8")
        for path in listed
        if (any(kind.search(path) for kind, _, _ in KINDS) or (path.startswith(CHECKLISTS) and path.endswith(".md")))
        and (ROOT / path).is_file()
    }


def problems(criteria: list[pl.Criterion], *tag_maps: dict[str, set[str]]) -> list[str]:
    known = {c.name for c in criteria}
    errors = [f"{c.name} has no milestone, or two" for c in criteria if len(pl.tags(c)) != 1]
    for names in tag_maps:
        errors += [f"{', '.join(sorted(names[n]))}: {n} is not a criterion of the plan" for n in sorted(names.keys() - known)]
    return errors


def current_milestone(epics: list[dict], status: dict) -> str:
    """The first one with an open task."""
    done = {tid for tid, entry in status["tasks"].items() if entry.get("status") == "done"}
    open_levels = {pl.milestone(t) for tid, t in pl.live_tasks(epics).items() if tid not in done}
    return min(open_levels, default=pl.MILESTONES[-1])


def report(
    criteria: list[pl.Criterion], covered: dict[str, set[str]], unsigned: dict[str, set[str]], level: str
) -> tuple[str, list[str]]:
    """A Markdown table of the features with criteria up to this milestone, and the criteria without a test."""
    rows: list[str] = []
    missing: list[str] = []
    total = 0
    for feature in dict.fromkeys(c.feature for c in criteria):
        own = [c for c in criteria if c.feature == feature and len(pl.tags(c)) == 1]
        due = [c for c in own if pl.tags(c)[0] <= level]
        if not due:
            continue
        open_ones = [c for c in due if c.name not in covered]
        names = [c.number + (" (check not signed)" if c.name in unsigned else "") for c in open_ones]
        rows.append(f"| {feature} | {len(due) - len(open_ones)} of {len(due)} | {', '.join(names) or '-'} | {len(own) - len(due)} |")
        missing += [c.name for c in open_ones]
        total += len(due)
    lines = [
        f"Acceptance criteria up to {level}: {total - len(missing)} of {total} have a test or a signed check.",
        "",
        "| Feature | Covered | Open | Later |",
        "|---|---|---|---|",
        *rows,
    ]
    return "\n".join(lines) + "\n", missing


def unchecked_fixtures(changed: list[str], body: str) -> list[str]:
    """The changed fixture files, when the box of the pull request is not checked."""
    visible = re.sub(r"<!--.*?-->", "", body, flags=re.S)
    return [] if FIXTURE_BOX_RE.search(visible) else [path for path in changed if FIXTURE_RE.search(path)]


def main(argv: list[str]) -> int:
    if len(argv) == 2 and argv[0] == "check-pr":
        changed = subprocess.run(
            ["git", "diff", "--name-only", "--diff-filter=d", "-z", argv[1], "HEAD"],
            cwd=ROOT, check=True, capture_output=True, text=True, encoding="utf-8",
        ).stdout.split("\0")
        files = unchecked_fixtures(changed, os.environ.get("PR_BODY", ""))
        for path in files:
            print(f"ERROR: {path} changed: check the box about fixture inputs in the description", file=sys.stderr)
        return 1 if files else 0
    closes = len(argv) == 2 and argv[0] == "--close" and argv[1] in pl.MILESTONES
    if argv and not closes:
        print(__doc__, file=sys.stderr)
        return 2

    epics = bp.parse()
    docs = pl.read_docs()
    criteria = [c for e in epics for c in pl.criteria(e["id"], docs[e["file"]])]
    covered, unsigned = tagged(evidence_files())
    level = argv[1] if closes else current_milestone(epics, bp.load_status())
    table, missing = report(criteria, covered, unsigned, level)
    print(table)
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary, "a", encoding="utf-8") as file:
            file.write(table)
    errors = problems(criteria, covered, unsigned)
    if closes:
        errors += [f"{name} has no test and no signed check" for name in missing]
    for error in errors:
        print(f"ERROR: {error}", file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
