#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Build docs/plan/progress.html from the plan's feature specs and docs/plan/status.json.

Usage:
  python3 -I docs/plan/tools/build_progress.py           # write progress.html
  python3 -I docs/plan/tools/build_progress.py --check   # validate only (CI): IDs, deps, status file

Sources of truth:
  features/E*.md   epics (# E..), features (## F..), task tables (| T.. | task | size | deps | milestone |)
  status.json      {"tasks": {"T2.3-04": {"status": "doing", "note": "...", "updated": "2026-12-18"}}}
Statuses: todo (default), doing, blocked, done. Coding agents update status.json when they finish a task.
"""
from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

PLAN = Path(__file__).resolve().parent.parent
FEATURES = PLAN / "features"
STATUS = PLAN / "status.json"
TEMPLATE = Path(__file__).resolve().parent / "progress.template.html"
OUT = PLAN / "progress.html"
STATUSES = ("todo", "doing", "blocked", "done")
SIZE_POINTS = {"S": 1, "M": 3, "L": 7}

EPIC_RE = re.compile(r"^#\s+(E\d+)\s+(.+?)\s*$")
FEATURE_RE = re.compile(r"^##\s+(F\d+\.\d+)\s+(.+?)\s*$")
MILESTONE_RE = re.compile(r"^\*\*Milestone\.\*\*\s*(.+)$")
TASK_ID_RE = re.compile(r"T\d+\.\d+-\d+[a-z]?")
ROW_RE = re.compile(r"^\|\s*(~~)?\s*(T\d+\.\d+-\d+[a-z]?)\s*(~~)?\s*\|(.*)\|\s*$")


def clean(cell: str) -> str:
    return cell.strip().replace("\\|", "|")


def parse() -> list[dict]:
    epics: list[dict] = []
    for path in sorted(FEATURES.glob("E*.md"), key=lambda p: int(re.match(r"E(\d+)", p.name).group(1))):
        epic = None
        feature = None
        for line in path.read_text(encoding="utf-8").splitlines():
            if m := EPIC_RE.match(line):
                epic = {"id": m[1], "name": m[2], "file": f"features/{path.name}", "features": []}
                epics.append(epic)
                continue
            if m := FEATURE_RE.match(line):
                feature = {"id": m[1], "name": m[2], "milestone": "", "tasks": []}
                if epic is None:
                    raise SystemExit(f"{path.name}: feature {m[1]} before an epic heading")
                epic["features"].append(feature)
                continue
            if line.startswith("## "):  # non-feature section (e.g. open questions) ends the feature
                feature = None
                continue
            if feature is None:
                continue
            if m := MILESTONE_RE.match(line):
                feature["milestone"] = m[1].strip()
                continue
            if m := ROW_RE.match(line):
                cells = [clean(c) for c in re.split(r"(?<!\\)\|", m[4])]
                if len(cells) < 4:
                    continue
                title, size, deps, milestone = cells[0], cells[1], cells[2], cells[3]
                retired = bool(m[1] or m[3]) or title.startswith("~~")
                feature["tasks"].append({
                    "id": m[2],
                    "title": title.strip("~ ").strip(),
                    "size": size.strip("~ ").strip(),
                    "deps": TASK_ID_RE.findall(deps),
                    "depsText": deps.strip("~ ").strip(),
                    "milestone": (re.search(r"M\d+[a-z]?", milestone) or [""])[0],
                    "retired": retired,
                    "source": f"features/{path.name}",
                })
    # Cross-cutting docs (02-architecture, 03-ai, 05/06) also define task rows; attach them to their feature by ID.
    features = {f["id"]: f for e in epics for f in e["features"]}
    known = {t["id"] for f in features.values() for t in f["tasks"]}
    for path in sorted(PLAN.glob("0*.md")):
        for line in path.read_text(encoding="utf-8").splitlines():
            m = ROW_RE.match(line)
            if not m or m[2] in known:
                continue
            cells = [clean(c) for c in re.split(r"(?<!\\)\|", m[4])]
            fid = "F" + m[2][1:].split("-")[0]
            if len(cells) < 4 or fid not in features:
                continue
            title, size, deps, milestone = cells[0], cells[1], cells[2], cells[3]
            features[fid]["tasks"].append({
                "id": m[2],
                "title": title.strip("~ ").strip(),
                "size": size.strip("~ ").strip(),
                "deps": TASK_ID_RE.findall(deps),
                "depsText": deps.strip("~ ").strip(),
                "milestone": (re.search(r"M\d+[a-z]?", milestone) or [""])[0],
                "retired": bool(m[1] or m[3]) or title.startswith("~~"),
                "source": path.name,
            })
            known.add(m[2])
    for f in features.values():
        f["tasks"].sort(key=lambda t: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", t["id"])])
    return epics


def malformed_rows() -> list[str]:
    """Rows of the epic files that look like a task but that parse() would leave out."""
    found = []
    for path in sorted(FEATURES.glob("E*.md")):
        inside = False  # inside a table whose header is "ID | Task | Size | Depends on | Milestone"
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            cells = [c.strip() for c in re.split(r"(?<!\\)\|", line)[1:-1]]
            if not line.startswith("|"):
                inside = False
            elif cells[:3] == ["ID", "Task", "Size"]:
                inside = True
            elif inside and not set(line) <= set("|-: ") and (len(cells) != 5 or not ROW_RE.match(line)):
                found.append(f"features/{path.name}:{number}: not a valid task row: {line[:60]}")
    return found


def load_status() -> dict:
    if not STATUS.exists():
        return {"tasks": {}}
    data = json.loads(STATUS.read_text(encoding="utf-8"))
    data.setdefault("tasks", {})
    return data


def check(epics: list[dict], status: dict) -> list[str]:
    errors: list[str] = []
    seen: dict[str, str] = {}
    all_tasks = [t for e in epics for f in e["features"] for t in f["tasks"]]
    for e in epics:
        for f in e["features"]:
            for t in f["tasks"]:
                if t["id"] in seen:
                    errors.append(f"duplicate task id {t['id']} ({seen[t['id']]} and {f['id']})")
                seen[t["id"]] = f["id"]
                if not t["retired"] and t["size"] not in SIZE_POINTS:
                    errors.append(f"{t['id']}: size '{t['size']}' is not S/M/L")
                if not t["retired"] and not t["milestone"]:
                    errors.append(f"{t['id']}: missing milestone")
    for t in all_tasks:
        for d in t["deps"]:
            if d not in seen:
                errors.append(f"{t['id']}: depends on unknown task {d}")
    for tid, s in status["tasks"].items():
        if tid not in seen:
            errors.append(f"status.json: unknown task {tid}")
        if s.get("status") not in STATUSES:
            errors.append(f"status.json: {tid} has invalid status {s.get('status')!r}")
    return errors


def _compact(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def render(epics: list[dict], status: dict) -> str:
    # One status entry per line, each line starting with its comma: pull requests that finish different
    # tasks then change different lines, and git merges them without a conflict.
    entries = [f"{_compact(tid)}:{_compact(entry)}" for tid, entry in status["tasks"].items()]
    lines = "\n,".join(entries)
    data = (
        f'{{"epics":{_compact(epics)},\n"sizePoints":{_compact(SIZE_POINTS)},\n"status":{{\n{lines}\n}}}}'
    ).replace("</", "<\\/")
    return TEMPLATE.read_text(encoding="utf-8").replace("/*__DATA__*/{}", data)


def build(epics: list[dict], status: dict) -> None:
    OUT.write_text(render(epics, status), encoding="utf-8")


def main() -> int:
    epics = parse()
    status = load_status()
    errors = check(epics, status)
    all_tasks = [t for e in epics for f in e["features"] for t in f["tasks"]]
    live = [t for t in all_tasks if not t["retired"]]
    points = sum(SIZE_POINTS.get(t["size"], 0) for t in live)
    n_feat = sum(len(e["features"]) for e in epics)
    print(f"{len(epics)} epics, {n_feat} features, {len(live)} live tasks ({points} pts) + "
          f"{len(all_tasks) - len(live)} retired, {len(status['tasks'])} status entries")
    for err in errors:
        print("ERROR:", html.unescape(err), file=sys.stderr)
    if "--check" in sys.argv:
        return 1 if errors else 0
    build(epics, status)
    print(f"wrote {OUT.relative_to(PLAN.parent.parent)}" + (f" ({len(errors)} validation errors)" if errors else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
