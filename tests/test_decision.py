"""Reproduce the adoption decision from archived runs without another model call."""

import json
import unittest
from pathlib import Path

from evaluate import CASES, LABELS, metrics


class DecisionTests(unittest.TestCase):
    def test_paired_changes(self):
        for name, errors, fixed, broken in (("first", 7, 0, 1), ("hybrid", 0, 2, 3)):
            with self.subTest(name=name):
                path = Path(__file__).resolve().parents[1] / "data" / (name + ".json")
                run = json.loads(path.read_text(encoding="utf8"))
                rows = run["rows"]
                self.assertEqual(
                    [(r["text"], r["gold"]) for r in rows],
                    [(text, LABELS[label]) for label, _, text in CASES],
                )
                for method in ["rules", "hybrid"]:
                    self.assertEqual(metrics(rows, method), run["methods"][method])
                self.assertEqual(sum(bool(r["reason"]) for r in rows), 10)
                self.assertEqual(sum(bool(r.get("error")) for r in rows), errors)
                changes = [r for r in rows if r["rules"] != r["hybrid"]]
                self.assertTrue(
                    all(r["reason"] and not r.get("error") for r in changes)
                )
                self.assertEqual(sum(r["hybrid"] == r["gold"] for r in changes), fixed)
                self.assertEqual(sum(r["rules"] == r["gold"] for r in changes), broken)
                if name == "hybrid":
                    self.assertEqual(len(changes), 6)
                    self.assertTrue(
                        any(r["danger"] and r["rules"] == r["gold"] for r in changes)
                    )
