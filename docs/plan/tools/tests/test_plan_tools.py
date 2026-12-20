# SPDX-License-Identifier: AGPL-3.0-only
"""Tests of the plan tools: one violating example per rule.

Run: python3 -I -m unittest discover -s docs/plan/tools/tests
"""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.dont_write_bytecode = True

import ac_coverage as ac  # noqa: E402
import plan_lint as pl  # noqa: E402
import tracker  # noqa: E402

DECISIONS = """## Decided
| ID | Decision | Replaces |
|---|---|---|
| D-001 | Something about O-E1-09 | O-E1-01, O-AI Q1 |

## Open (needs the owner)
| O-E2-02 | Question |
<!--
| O-E3-03 | Example |
-->
"""
ARCHITECTURE = "### 9.2 Roles\n\n  | Role | LOGIN |\n  |---|---|\n  | `dawwen_app` | yes |\n\n### 9.3 Next\n"


def task(tid: str, deps: str = "—", milestone: str = "M0", size: str = "S", **extra: object) -> dict:
    return {
        "id": tid, "title": "Title", "size": size, "deps": pl.bp.TASK_ID_RE.findall(deps), "depsText": deps,
        "milestone": milestone, "retired": False, "source": "features/E0.md", **extra,
    }


def plan(*tasks: dict) -> list[dict]:
    feature = {"id": "F0.1", "name": "Feature", "milestone": "M0", "tasks": list(tasks)}
    return [{"id": "E0", "name": "Epic", "file": "features/E0.md", "features": [feature]}]


def lint(*tasks: dict, spec: str = "", **docs: str) -> pl.Report:
    texts = {
        "00-decisions.md": DECISIONS, "02-architecture.md": ARCHITECTURE, "04-features.md": "",
        "features/E0.md": spec, **docs,
    }
    return pl.lint(plan(*tasks), {"tasks": {}}, texts)


class Rules(unittest.TestCase):
    def assert_one(self, messages: list[str], part: str) -> None:
        self.assertEqual(len(messages), 1, messages)
        self.assertIn(part, messages[0])

    def test_a_valid_plan_has_no_findings(self) -> None:
        spec = "## F0.1 Feature\n**Acceptance criteria.**\n1. (M0) Given a tag first.\n2. Given a tag last. (M1)\n"
        report = lint(task("T0.1-01"), task("T0.1-02", "T0.1-01 (after it), soft: F0.1", "M1"), spec=spec)
        self.assertEqual((report.errors, report.warnings), ([], []))
        self.assertEqual(report.soft, ["T0.1-02: soft: F0.1"])

    def test_task_table(self) -> None:
        self.assert_one(lint(task("T0.1-01"), task("T0.1-01")).errors, "duplicate task id")
        self.assert_one(lint(task("T0.1-01", size="XL")).errors, "is not S/M/L")
        self.assert_one(lint(task("T0.1-01", "T0.1-09")).errors, "unknown task T0.1-09")

    def test_retired_rows(self) -> None:
        retired = task("T0.1-01", size="", milestone="", retired=True)
        self.assertEqual(lint(retired).errors, [])
        self.assert_one(lint(retired, task("T0.1-02", "T0.1-01")).errors, "depends on retired task")

    def test_malformed_rows(self) -> None:
        self.addCleanup(setattr, pl.bp, "FEATURES", pl.bp.FEATURES)
        head = "| ID | Task | Size | Depends on | Milestone |\n|---|---|---|---|---|\n"
        rows = ["| T0.1-01 | a \\| b | S | — | M0 |", "| ~~T0.1-02~~ | old | S | — | M0 |", "| `T0.1-03` | a | S | — | M0 |",
                "| T0.1-04 | a | S | M0 |"]
        with tempfile.TemporaryDirectory() as folder:
            pl.bp.FEATURES = Path(folder)
            (Path(folder) / "E0-x.md").write_text(head + "\n".join(rows) + "\n\n| other | table |\n", encoding="utf-8")
            found = pl.bp.malformed_rows()
        self.assertEqual([line.split(": ")[0] for line in found], ["features/E0-x.md:5", "features/E0-x.md:6"])

    def test_later_milestone(self) -> None:
        report = lint(task("T0.1-01", "T0.1-02"), task("T0.1-02", milestone="M1"))
        self.assert_one(report.errors, "only done in M1")
        self.assertEqual(lint(task("T0.1-01", "T0.1-02", "M1"), task("T0.1-02", milestone="M1a")).errors, [])

    def test_cycle(self) -> None:
        report = lint(task("T0.1-01", "T0.1-02"), task("T0.1-02", "T0.1-01"))
        self.assert_one(report.errors, "T0.1-01 -> T0.1-02 -> T0.1-01")

    def test_dependency_text(self) -> None:
        """[F0.1-AC9] Free text instead of a task id."""
        self.assert_one(lint(task("T0.1-01", "SPIKE-01", "M5")).errors, "has no task id")
        self.assert_one(lint(task("T0.1-01"), task("T0.1-02", "T0.1-01, F0.4", "M1")).errors, "names a feature")
        self.assert_one(lint(task("T0.1-01", "(F0.4)", "M1")).errors, "names a feature")
        self.assert_one(lint(task("T0.1-01"), task("T0.1-02", "T0.1-01 and F0.4")).errors, "names a feature")
        later = lint(task("T0.1-01", "F0.4", "M3"))
        self.assertEqual(later.errors, [])
        self.assert_one(later.warnings, "names a feature")

    def test_large_small_task(self) -> None:
        self.assert_one(lint(task("T0.1-01", title="x" * 401)).warnings, "one day of work")

    def test_proposed_task_that_is_live(self) -> None:
        doc = "## Proposed tasks\n| `T0.1-01` | Title |\n"
        self.assert_one(lint(task("T0.1-01"), **{"04-features.md": doc}).errors, "already a live row")

    def test_criteria(self) -> None:
        """[F0.1-AC8] A criterion without a milestone fails with its name."""
        head = "## F0.1 Feature\n**Acceptance criteria.**\n"
        self.assert_one(lint(spec=head + "1. Given (M1) in the\n   middle.\n").errors, "F0.1-AC1 has no milestone tag")
        self.assert_one(lint(spec=head + "1. (M0) Given both. (M1)\n").errors, "two milestone tags")
        self.assert_one(lint(spec=head + "1. (M0) A.\n1. (M0) B.\n").errors, "defined twice")
        self.assert_one(lint(spec=head + "1. (M0) A.\n**Note.** x\n2. (M0) B.\n").errors, "outside a list")
        self.assert_one(lint(spec=head + "1. (M0) A.\n3. (M0) C.\n").errors, "no acceptance criterion [2]")
        after = head + "1. (M0) A.\n\n**Tests.** None.\n1. not a criterion\n"
        self.assertEqual(lint(spec=after).errors, [])

    def test_questions(self) -> None:
        """[F0.1-AC9] An unknown question."""
        self.assertEqual(lint(spec="O-E1-01 and O-E2-02").errors, [])
        for unknown in ("O-E1-09", "O-E3-03"):  # only in the text of a decision; only in a comment
            self.assert_one(lint(spec=f"see {unknown}").errors, f"{unknown} is neither open nor replaced")

    def test_roles(self) -> None:
        """[F0.1-AC9] An unknown database role."""
        self.assertEqual(lint(spec="`dawwen_app` `powersync_storage`").errors, [])
        self.assert_one(lint(spec="`dawwen_admin`").errors, "`dawwen_admin` is not a Postgres role")

    def test_schema_markers(self) -> None:
        """[F0.1-AC9] An open schema marker, in each form that the plan has used."""
        for marker in (
            "`x` (proposed)", "`x` (proposed for 02)", "*Proposed*: `x`", "**proposed** `x`", "`x` (text; proposed)",
            "`x`, proposed)", "+ proposed `x`", "proposed to 02", "a proposed column",
            "(Proposed)", "Proposed: `x`", "proposed table `x`", "Note for the 02 owner: `x`", "`x` is not yet in 02",
        ):
            with self.subTest(marker=marker):
                self.assert_one(lint(spec=marker).errors, "open 'Proposed' schema marker")

    def test_proposed_is_also_a_plain_word(self) -> None:
        """[F0.1-AC9] The assistant proposes items; that is not a schema marker."""
        for text in ("the proposed items", "status `proposed`", "`extraction_items.proposed`", "a 'Proposed' marker", "(proposed items)",
                     "(the owner proposed)"):
            with self.subTest(text=text):
                self.assertEqual(lint(spec=text).errors, [])


class GeneratedNumbers(unittest.TestCase):
    tasks = (
        task("T0.1-01", size="M"),
        task("T0.1-02", "T0.1-01", size="L"),
        task("T0.1-03", "T0.1-01", size="S"),
        task("T0.1-04", "T0.1-02, T0.1-03", "M1", size="M"),
        task("T0.1-05", size="L", retired=True),
    )

    def test_chains(self) -> None:
        tasks = pl.live_tasks(plan(*self.tasks))
        self.assertEqual(pl.longest_chain(tasks, "M0", inside=True), (10, ["T0.1-01", "T0.1-02"]))
        self.assertEqual(pl.longest_chain(tasks, "M1", inside=True), (3, ["T0.1-04"]))
        self.assertEqual(pl.longest_chain(tasks, "M1", inside=False)[0], 13)

    def test_totals(self) -> None:
        text = "\n".join([
            "| E0 Epic | [E0-x.md](x) | F0.1 (1) | 9 | 9 | M0 9 |",
            "| **Total** | | **9** | **9** | **9** | M0 9 |",
            "Task counts per milestone: M0 9. Retired rows are not counted.",
            "| F0.1 | [Feature](x) | M0 | — | 9 | 9 | — |",
            "| F0.1 | another table | 9 |",
        ])
        self.assertEqual(pl.render_features_doc(text, plan(*self.tasks)).splitlines(), [
            "| E0 Epic | [E0-x.md](x) | F0.1 (1) | 4 | 14 | M0 11 · M1 3 |",
            "| **Total** | | **1** | **4** | **14** | M0 11 · M1 3 |",
            "Task counts per milestone: M0 3 · M1 1 · M2 0 · M3 0 · M4 0 · M5 0 · M6 0 · M7 0. Retired rows are not counted.",
            "| F0.1 | [Feature](x) | M0 | — | 4 | 14 | — |",
            "| F0.1 | another table | 9 |",
        ])

    def test_roadmap(self) -> None:
        text = (
            "## Milestone summary\n| **M0** | Theme | F0.1 | 9 | 9 | 9 |\n## Other\n| **M0** | a | b | c | d | e |\n"
            "<!-- plan-lint:critical-path -->\nold\n<!-- /plan-lint:critical-path -->\n"
        )
        result = pl.render_roadmap(text, plan(*self.tasks))
        self.assertIn("| **M0** | Theme | F0.1 | 3 | 11 | 10 |", result)
        self.assertIn("| **M0** | a | b | c | d | e |", result)
        self.assertIn("| M0 | `T0.1-01` → `T0.1-02` | 10 | 10 |", result)
        self.assertNotIn("old", result)
        self.assertEqual(pl.render_roadmap(result, plan(*self.tasks)), result)


class Tracker(unittest.TestCase):
    live = {"T0.1-01", "T0.1-02", "T0.1-10"}
    empty: dict = {"tasks": {}}

    def test_mark_done(self) -> None:
        status = {"tasks": {"T0.1-10": {"status": "doing", "note": "half"}}}
        result = tracker.mark_done(status, self.live, ["T0.1-10", "T0.1-02"], "2026-01-02")
        self.assertEqual(list(result["tasks"]), ["T0.1-02", "T0.1-10"])
        self.assertEqual(result["tasks"]["T0.1-10"], {"status": "done", "note": "half", "updated": "2026-01-02"})
        with self.assertRaises(SystemExit):
            tracker.mark_done(self.empty, self.live, ["T9.9-99"], "2026-01-02")

    def test_check_pr(self) -> None:
        """[F0.1-AC6] An unknown id fails. [F0.1-AC7] So does a task that only the description or the status
        finishes. (`check:plan` in CI proves that progress.html does not drift.)"""
        after = {"tasks": {"T0.1-01": {"status": "done"}}}
        body = "<!-- Closes T0.1-02 -->\nCloses T0.1-01\n"
        self.assertEqual(tracker.check_pr(body, self.empty, after, self.live), [])
        self.assertEqual(tracker.check_pr("no tasks", after, after, self.live), [])
        self.assertIn("no 'Closes T0.1-01' line", tracker.check_pr("", self.empty, after, self.live)[0])
        self.assertIn("not done", tracker.check_pr("- closes T0.1-02", self.empty, self.empty, self.live)[0])
        self.assertIn("no such live task", tracker.check_pr("Closes T9.9-99", self.empty, self.empty, self.live)[0])



def tag(name: str) -> str:
    """Not written out in the examples below: the tool reads this file too."""
    return f"[{name}]"


class Coverage(unittest.TestCase):
    criteria = pl.criteria("E9", "\n".join([
        "## F9.1 Example", "", "**Acceptance criteria.**",
        "1. (M0) One.", "2. (M0) Two.", "2a. (M1) Three.", "3. (M0) Four.",
    ]))

    def test_what_counts(self) -> None:
        covered, unsigned = ac.tagged({
            "a.test.ts": "\n".join([
                f"test('{tag('F9.1-AC1')} and {tag('F9.1-AC2a')} work', () => {{",
                f"  // {tag('F9.1-AC3')} is elsewhere",
                f"  run(); // '{tag('F9.1-AC3')}",
                f"  const data = '{tag('F9.1-AC3')}';",
            ]),
            "docs/qa/checklists/F9.1.md": f"About {tag('F9.1-AC3')}\n- [x] 2026-12-20, 0.1.0: {tag('F9.1-AC2')} look\n- [ ] {tag('F9.1-AC3')} tap\n- [x] {tag('F9.1-AC4')} no day\n",
        })
        self.assertEqual(covered, {
            "F9.1-AC1": {"a.test.ts"}, "F9.1-AC2a": {"a.test.ts"}, "F9.1-AC2": {"docs/qa/checklists/F9.1.md"},
        })
        self.assertEqual(unsigned, {name: {"docs/qa/checklists/F9.1.md"} for name in ("F9.1-AC3", "F9.1-AC4")})

    def test_titles(self) -> None:
        name = tag("F9.1-AC1")
        for path, text in {
            "a.spec.ts": f"test.each([\n  ['f(x)'],\n])('{name} %s', (a) => {{",
            "b.test.tsx": f"// SPDX\n/** A. */\ntest.each([1, 2])(\n  '{name} %s',\n",
            "c.test.ts": f"describe(`{name} all`, () => {{",
            "test_d.py": f'    def test_a(self) -> None:\n        """{name} Docstring."""',
            "src/lib.rs": f"    /// {name} Comment.\n    /// More.\n    #[test]",
            "apps/mobile/.maestro/e.yaml": f'name: "{name} flow"',
        }.items():
            self.assertEqual(ac.tagged({path: text})[0], {"F9.1-AC1": {path}}, path)

    def test_other_text_is_not_a_title(self) -> None:
        name = tag("F9.1-AC1")
        for path, text in {
            "a.test.ts": f"  // test('{name} x', () => {{",
            "b.test.ts": f"/**\n * it('{name} x'\n */",
            "c.test.ts": f"expect(test.title).toBe('{name} x');",
            "d.test.ts": f"const t = [\n  '{name} x',\n];",
            "e.test.ts": f"run(test.name)('{name} x');",
            "test_f.py": f'def helper():\n    """{name} x"""',
            "src/g.rs": f"/// {name} x\nfn main() {{}}\n#[test]",
            "a.ts": f"test('{name} x', () => {{",
        }.items():
            self.assertEqual(ac.tagged({path: text}), ({}, {}), path)

    def test_a_file_with_a_skipped_test_covers_nothing(self) -> None:
        title = f"test('{tag('F9.1-AC1')} a', () => {{}});\n"
        for skipped in ("describe.skip('x'", "test.skip.each([1])(", "it.todo('x'", "test.fails('x'", "xit('x'", "test.concurrent.skip('x'", "ctx.skip()", "t.skip()", "it.only('x'"):
            self.assertEqual(ac.tagged({"a.test.ts": title + skipped}), ({}, {}), skipped)
        docstring = f'def test_a():\n    """{tag("F9.1-AC1")} A."""\n'
        for skipped in ("@unittest.skip('x')", "@skip('x')", "self.skipTest('x')", "pytest.skip('x')", "raise SkipTest('x')"):
            self.assertEqual(ac.tagged({"test_a.py": f"{docstring}    {skipped}"}), ({}, {}), skipped)
        for skipped in ("pytestmark = pytest.mark.skip", "pytestmark = [pytest.mark.skipif(True, reason='x')]"):
            self.assertEqual(ac.tagged({"test_a.py": f"{skipped}\n{docstring}"}), ({}, {}), skipped)
        for signature in ("async def test_a():", "def test_a(\n    a,\n    b,\n) -> None:"):
            text = docstring.replace("def test_a():", signature)
            self.assertEqual(ac.tagged({"test_a.py": text})[0], {"F9.1-AC1": {"test_a.py"}}, signature)
        example = docstring + "    data = 'self.skipTest(1)'"
        self.assertEqual(ac.tagged({"test_a.py": example})[0], {"F9.1-AC1": {"test_a.py"}})
        self.assertEqual(ac.tagged({"a.test.ts": title + "list.skip(1)"})[0], {"F9.1-AC1": {"a.test.ts"}})

    def test_report_names_what_is_open(self) -> None:
        """[F0.7-AC8] A criterion of this milestone without a test is named; a later one is not."""
        table, missing = ac.report(self.criteria, {"F9.1-AC1": {"a"}}, {"F9.1-AC3": {"b"}}, "M0")
        self.assertEqual(missing, ["F9.1-AC2", "F9.1-AC3"])
        self.assertIn("| F9.1 | 1 of 3 | 2, 3 (check not signed) | 1 |", table)
        self.assertEqual(ac.report(self.criteria, {}, {}, "M1")[1][2], "F9.1-AC2a")

    def test_problems(self) -> None:
        """[F0.7-AC17] A criterion without a milestone fails with its name."""
        untagged = pl.criteria("E9", "## F9.2 Example\n**Acceptance criteria.**\n1. No milestone.\n")
        self.assertEqual(ac.problems(untagged, {}), ["F9.2-AC1 has no milestone, or two"])
        self.assertEqual(ac.problems(self.criteria, {"F9.1-AC1": {"a"}}), [])
        self.assertIn("a: F9.1-AC7 is not", ac.problems(self.criteria, {"F9.1-AC7": {"a"}})[0])

    def test_current_milestone(self) -> None:
        epics = plan(task("T0.1-01"), task("T0.1-02", milestone="M1"))
        self.assertEqual(ac.current_milestone(epics, {"tasks": {}}), "M0")
        self.assertEqual(ac.current_milestone(epics, {"tasks": {"T0.1-01": {"status": "done"}}}), "M1")

    def test_changed_fixtures_need_the_box(self) -> None:
        changed = ["packages/ai/fixtures/a.json", "packages/testing/src/fixtures.ts", "tools/scripts/check-fixtures.ts"]
        box = "fixture inputs are synthetic and contain no owner or third-party data"
        self.assertEqual(ac.unchecked_fixtures(changed, f"- [ ] {box}"), changed[:2])
        self.assertEqual(ac.unchecked_fixtures(changed, f"<!-- \n- [x] {box}\n-->"), changed[:2])
        self.assertEqual(ac.unchecked_fixtures(changed, f"- [x] {box}\r\n"), [])
        self.assertEqual(ac.unchecked_fixtures(["a.ts"], ""), [])


if __name__ == "__main__":
    unittest.main()
