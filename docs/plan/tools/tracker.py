#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Progress tracker (D-071, T0.1-12). A pull request marks the tasks it finishes as done.

Usage:
  python3 -I docs/plan/tools/tracker.py done T0.1-11 T0.1-12   # update status.json and progress.html
  python3 -I docs/plan/tools/tracker.py check-pr HEAD^1        # CI: PR_BODY and status.json agree
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True

import build_progress as bp  # noqa: E402

CLOSES_RE = re.compile(r"^\s*(?:[-*]\s+)?closes:?\s+(.*)$", re.I | re.M)


def natural(tid: str) -> list[object]:
    return [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", tid)]


def mark_done(status: dict, live: set[str], ids: list[str], today: str) -> dict:
    unknown = [tid for tid in ids if tid not in live]
    if unknown:
        raise SystemExit(f"not a live task: {', '.join(unknown)}")
    tasks = dict(status["tasks"])
    for tid in ids:
        tasks[tid] = {**tasks.get(tid, {}), "status": "done", "updated": today}
    return {**status, "tasks": {tid: tasks[tid] for tid in sorted(tasks, key=natural)}}


def closed_tasks(body: str) -> set[str]:
    """Ids on 'Closes T…' lines, without the HTML comments of the PR template."""
    text = re.sub(r"<!--.*?-->", "", body, flags=re.S)
    return {tid for line in CLOSES_RE.findall(text) for tid in bp.TASK_ID_RE.findall(line)}


def done(status: dict) -> set[str]:
    return {tid for tid, entry in status["tasks"].items() if entry.get("status") == "done"}


def check_pr(body: str, before: dict, after: dict, live: set[str]) -> list[str]:
    closed = closed_tasks(body)
    errors = [f"'Closes {tid}': no such live task" for tid in sorted(closed - live, key=natural)]
    errors += [
        f"'Closes {tid}': not done in status.json; run python3 -I docs/plan/tools/tracker.py done {tid}"
        for tid in sorted((closed & live) - done(after), key=natural)
    ]
    errors += [
        f"{tid} became done in status.json but the description has no 'Closes {tid}' line"
        for tid in sorted(done(after) - done(before) - closed, key=natural)
    ]
    return errors


def main(argv: list[str]) -> int:
    epics = bp.parse()
    live = {t["id"] for e in epics for f in e["features"] for t in f["tasks"] if not t["retired"]}
    status = bp.load_status()
    if len(argv) > 1 and argv[0] == "done":
        status = mark_done(status, live, argv[1:], date.today().isoformat())
        bp.STATUS.write_text(json.dumps(status, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        bp.build(epics, status)
        return 0
    if len(argv) == 2 and argv[0] == "check-pr":
        before = json.loads(
            subprocess.run(
                ["git", "show", f"{argv[1]}:docs/plan/status.json"],
                cwd=bp.PLAN, check=True, capture_output=True, text=True, encoding="utf-8",
            ).stdout
        )
        errors = check_pr(os.environ.get("PR_BODY", ""), before, status, live)
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
        return 1 if errors else 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
