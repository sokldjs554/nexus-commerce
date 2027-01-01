"""End-to-end checks for the read-only conversation and column mapper."""

import io
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient
from openpyxl import Workbook

import engine
from inputs import inspect_columns, parse


class Chat(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.enterContext(
            patch.dict(
                os.environ,
                dict(
                    NEXUS_DB=temp.name + "/demo.db",
                    NEXUS_HOST="",
                    NEXUS_TEAM="0",
                    NEXUS_USERS=temp.name + "/missing",
                ),
            )
        )
        import app

        self.enterContext(patch.object(app, "DB", Path(temp.name) / "demo.db"))
        app.init()
        self.client = TestClient(app.app, headers={"X-Nexus": "1"})
        self.scope = {}

    def ask(self, text, **extra):
        response = self.client.post(
            "/api/ask/1", json=dict(question=text, scope=self.scope, **extra)
        )
        response.raise_for_status()
        res = response.json()
        self.scope = res["scope"]
        return res

    def test_report_dialogue(self):
        first = self.ask("이 후기 파일에서 다음 주에 꼭 봐야 할 일 두 개만 알려줘.")
        self.assertEqual(
            [x["topic"] for x in first["tasks"]], ["안전 신호", "포장 파손"]
        )
        self.assertEqual(first["count"], 135)
        r = self.ask("텀블러 포장은 배송 얘기와 섞인 것도 넣어 줘.")
        self.assertEqual(
            (r["count"], r["total"], r["then"], r["before"]), (45, 132, 5, 105)
        )
        self.assertEqual(len(set(r["extra"])), 17)
        self.assertEqual(len(set(r["ids"])), 45)
        self.scope["exclude"] = [r["extra"][0]]
        updated = self.ask("", run=True)
        self.assertEqual((updated["count"], updated["total"]), (44, 131))
        self.assertNotIn(r["extra"][0], updated["ids"])
        self.scope["exclude"] = []
        docs = self.ask(
            "물류팀 요청서로 만들어. 마케팅팀에는 확정 전까지 쓰지 말아야 할 표현만 알려줘."
        )
        self.assertEqual(len(docs["documents"]), 2)
        self.assertIn("45/132", docs["documents"][0]["body"])
        self.assertIn("보류", docs["documents"][1]["body"])
        self.assertIn(
            "SKU", self.ask("그럼 광고 때문에 반품이 늘어난 거야?")["message"]
        )
        self.assertIn(
            "기준 저장", self.ask("다음 파일에서도 이 기준으로 해줘.")["message"]
        )
        self.assertEqual(self.ask("", run=True), docs)
        self.assertFalse(self.client.get("/api/state").json()["drafts"])

    def test_followups_and_unknown_product(self):
        r = self.ask("최근 7일 텀블러 포장 불만")
        self.assertEqual((r["count"], r["then"]), (28, 1))
        self.assertEqual(self.ask("배송과 섞인 것도 포함해줘")["count"], 45)
        self.assertEqual(self.ask("주 분류만")["count"], 28)
        self.assertEqual(self.ask("14일로")["count"], 29)
        self.assertNotIn("summary", self.ask("냉장고 포장 불만"))
        self.assertNotIn("summary", self.ask("머그랑 텀블러 불만"))
        self.assertEqual(
            self.ask("핸드워시는?")["scope"]["product"], "포레스트 핸드워시"
        )
        self.assertEqual(self.scope["topic"], "포장 파손")
        self.assertEqual(self.scope["days"], 14)

    def test_keyword_and_zero(self):
        r = self.ask("전체 기간 ‘선물’ 후기")
        self.assertEqual(r["total"], 1000)
        self.assertGreater(r["count"], 0)
        z = self.ask("‘없는단어123’ 물류팀 요청서")
        self.assertEqual(z["ids"], [])
        self.assertEqual(z["documents"], [])

    def test_model_and_boundary(self):
        with patch.object(engine, "API", "http://127.0.0.1:11434"), patch.object(
            engine, "infer", return_value=("회의 안건", 40)
        ) as infer:
            self.ask("텀블러 포장 불만")
            self.assertIn(
                "SKU", self.ask("광고 때문에 반품이 늘었니?", creative=True)["message"]
            )
            self.assertNotIn("summary", self.ask("게시해줘", creative=True))
            infer.assert_not_called()
            r = self.ask("한 문장으로 정리", creative=True, history=["010-1234-1234"])
            self.assertIn("28/132", infer.call_args.args[0])
            self.assertNotIn("010-1234", infer.call_args.args[0])
            self.assertEqual(r["documents"][0]["body"], "회의 안건")
            infer.side_effect = TimeoutError()
            self.assertIn("연결하지 못", self.ask("다시", creative=True)["message"])
        with patch.object(engine, "API", "https://example.com"), patch.object(
            engine, "infer"
        ) as call:
            self.ask("안녕", creative=True)
            call.assert_not_called()

    def test_role(self):
        with patch(
            "access.who",
            return_value={"user": "reader", "role": "viewer", "team": True},
        ):
            self.assertEqual(self.ask("요약")["count"], 135)
            self.assertEqual(
                self.client.post(
                    "/api/ask/1", json={"creative": True, "question": "hi"}
                ).status_code,
                403,
            )
            self.assertEqual(
                self.client.post(
                    "/api/import?preview=true&name=test.csv", content=b"a"
                ).status_code,
                403,
            )
        self.assertEqual(
            self.client.post("/api/ask/1", json={"scope": {"days": -1}}).status_code,
            422,
        )

    def test_preview_then_replay(self):
        self.ask("텀블러 포장")
        raw = "평점,내용,기타,상품,후기번호,등록일\n2점,상자가 찢어졌어요,x,컵,abc,2026.12.14".encode(
            "cp949"
        )
        url = "/api/import?name=review.csv"
        info = self.client.post(url + "&preview=true", content=raw).json()
        self.assertEqual(info["mapping"], [4, 5, 3, 0, 1])
        self.assertEqual(len(self.client.get("/api/state").json()["batches"]), 1)
        self.assertEqual(
            self.client.post(url + "&mapping=0,0,1,2,3", content=raw).status_code, 400
        )
        batch = self.client.post(url + "&mapping=4,5,3,0,1", content=raw).json()

        def run():
            return self.client.post(
                "/api/ask/" + str(batch), json={"run": True, "scope": self.scope}
            ).json()

        self.assertNotIn("summary", run())
        self.scope["product"] = "컵"
        self.assertEqual(run()["count"], 1)

    def test_excel(self):
        book = Workbook()
        book.active.append(["extra", "text", "rating", "date", "product", "id"])
        book.active.append(["ignored", "후기", 4, "2026-12-23", "조명", "001"])
        f = io.BytesIO()
        book.save(f)
        info = inspect_columns(f.getvalue(), True)
        rows, errors = parse(f.getvalue(), True, info["mapping"])
        self.assertEqual(rows, [["001", "2026-12-23", "조명", 4, "후기"]])
        self.assertFalse(errors)
