import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from openpyxl import Workbook
from study import HEADERS, report


class StudyTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "study.xlsx"
        self.book = Workbook()
        self.sheet = self.book.active
        self.sheet.title = "관찰 기록"
        for row in (["title"], ["guide"], HEADERS):
            self.sheet.append(row)

    def summarize(self, *rows):
        for pid, mode, task, result, seconds, risk in rows:
            self.sheet.append(
                [
                    pid,
                    "1차" if pid <= "P20" else "2차",
                    "경험 비공개",
                    mode,
                    task,
                    result,
                    seconds,
                    risk,
                    "비공개 메모",
                ]
            )
        self.book.save(self.path)
        return report(self.path)

    def test_blank_is_not_success(self):
        self.assertIn(
            "보류", self.summarize(("P01", None, "긴급 원문", None, None, None))
        )

    def test_separate_cohorts_and_private_notes(self):
        summary = self.summarize(
            ("P01", "직접", "긴급 원문", "혼자 완료", 20, "놓침"),
            ("P01", "직접", "포장 건수", "도움 후 완료", 90, "—"),
            ("P02", "직접", "긴급 원문", "혼자 완료", 30, "확인"),
            ("P03", "자기보고", "포장 건수", "혼자 완료", 999, "—"),
            ("P21", "대리", "팀별 문서", "미완료", 88, "—"),
        )
        for text in (
            "1차 · 직접 · 2명",
            "1차 · 자기보고 · 1명",
            "2차 · 대리 · 1명",
            "25초 (2건)",
            "놓친 사례 1/2건",
            "**포장 건수**",
            "안전 관련",
        ):
            self.assertIn(text, summary)
        for text in ("비공개", "P01", "999초", "90초", "88초"):
            self.assertNotIn(text, summary)

    def test_duplicate(self):
        row = ("P01", "직접", "긴급 원문", "혼자 완료", None, None)
        with self.assertRaisesRegex(ValueError, "중복"):
            self.summarize(row, row)

    def test_missing_mode(self):
        with self.assertRaisesRegex(ValueError, "조작"):
            self.summarize(("P01", None, "긴급 원문", "혼자 완료", None, None))

    def test_ties(self):
        summary = self.summarize(
            ("P03", "자기보고", "포장 건수", "도움 후 완료", None, "—"),
            ("P03", "자기보고", "팀별 문서", "미완료", None, "—"),
        )
        self.assertIn("**포장 건수 · 팀별 문서**", summary)
