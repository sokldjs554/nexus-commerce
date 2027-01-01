"""Regression tests for evidence, permissions, routing and model failure."""

import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient

import agent, engine

ASSIGNMENT = (
    "최근 7일 급증한 불만을 찾아 관련 언급까지 확인하고 담당 팀별 초안을 만들어 줘"
)


class AgentTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.enterContext(
            patch.dict(
                os.environ,
                dict(
                    NEXUS_TEAM="0",
                    NEXUS_USERS=temp.name + "/missing",
                    NEXUS_HOST="",
                    NEXUS_DB=temp.name + "/demo.db",
                ),
            )
        )
        import app

        self.enterContext(patch.object(app, "DB", Path(temp.name) / "demo.db"))
        app.init()
        self.app = app
        self.c = TestClient(app.app, headers={"X-Nexus": "1"})
        self.enterContext(patch.object(engine, "API", "http://127.0.0.1:11434"))

    def ask(self, text=ASSIGNMENT, **kwargs):
        job = {"question": text, "revision": 0, "use_model": False, **kwargs}
        r = self.c.post("/api/agent/1", json=job)
        r.raise_for_status()
        return r.json()

    def test_signal_and_investigation(self):
        changes = self.c.get("/api/signals/1").json()
        first = changes["changes"][0]
        self.assertAlmostEqual(first["delta"], 100 * (28 / 132 - 1 / 105))
        self.assertEqual(len(changes["alerts"]), 1)
        before = self.c.get("/api/state").json()
        with patch.object(engine, "infer") as model:
            r = self.ask(use_model=True)
            model.assert_not_called()
        self.assertEqual((r["count"], r["total"], len(r["extra"])), (45, 132, 17))
        self.assertEqual(
            [x["title"] for x in r["documents"]], ["물류 요청서", "마케팅 검토"]
        )
        self.assertEqual(len(r["ids"]), len(set(r["ids"])))
        self.assertEqual(r["agent"]["alerts"], changes["alerts"])
        self.assertEqual(before, self.c.get("/api/state").json())

    def test_no_comparison(self):
        self.assertEqual(
            self.c.get("/api/signals/1?threshold=25").json()["changes"], []
        )
        self.assertNotIn("documents", self.ask(threshold=25))
        self.assertNotIn("documents", self.ask("전체 기간 급증한 불만을 알려 줘"))
        self.assertNotIn("summary", self.ask("냉장고 포장 불만을 찾아줘"))
        self.assertNotIn("summary", self.ask("핸드워시와 텀블러 중 어느 게 더 문제야?"))

    def test_safety_and_boundaries(self):
        result = self.ask("안전 신호 먼저 확인하고 광고 문구 작성")
        self.assertEqual(result["scope"]["docs"], ["팀 보고서"])
        self.assertEqual(len(result["ids"]), 1)
        with patch.object(engine, "infer") as call:
            for text in (
                "이 내용을 발송해 줘",
                "광고 때문에 반품이 늘었어?",
                "승인해줘",
            ):
                self.assertNotIn("summary", self.ask(text, use_model=True))
            call.assert_not_called()

    def test_ai_selects_tool_from_allowlist(self):
        with patch.object(
            engine,
            "infer",
            return_value=('{"tool":"growth","output":"quality","mentions":false}', 23),
        ) as call:
            r = self.ask("이번 리뷰에서 손볼 곳을 찾아 줘", use_model=True)
            self.assertEqual(r["count"], 28)
            self.assertEqual(r["scope"]["docs"], ["상품 기획"])
            self.assertIn(engine.MODEL, r["agent"]["trace"][0]["detail"])
            self.assertNotIn("손잡이", call.call_args.args[0])
            self.assertNotIn("텀블러", call.call_args.args[0])

    def test_invalid_plan_never_executes_other_tools(self):
        for fake in [
            '{"tool":"approve","output":"quality","mentions":true}',
            '{"tool":"growth","output":"auto","mentions":false,"product":"A"}',
            "no JSON",
        ]:
            with patch.object(engine, "infer", return_value=(fake, 23)):
                r = self.ask("어떤 리뷰부터 살펴볼까?", use_model=True)
                self.assertIn("규칙 계획", r["agent"]["trace"][0]["detail"])
                self.assertEqual(r["count"], 28)
        with patch.object(engine, "infer", side_effect=TimeoutError()):
            self.assertIn(
                "규칙 계획",
                self.ask("리뷰 분석", use_model=True)["agent"]["trace"][0]["detail"],
            )
        with patch.object(engine, "API", "https://example.com"), patch.object(
            engine, "infer"
        ) as call:
            self.ask("리뷰 분석", use_model=True)
            call.assert_not_called()

    def test_roles_and_revision(self):
        with patch(
            "access.who",
            return_value={"role": "viewer", "user": "viewer", "team": True},
        ):
            self.assertEqual(self.c.get("/api/signals/1").status_code, 200)
            self.assertEqual(
                self.c.post(
                    "/api/agent/1", json={"question": "안전", "revision": 0}
                ).status_code,
                403,
            )
        with patch(
            "access.who",
            return_value={"role": "editor", "user": "editor", "team": True},
        ):
            self.assertEqual(self.ask("반복되는 불만 조사만")["documents"], [])

        def update(_):
            with self.app.db() as conn:
                conn.execute("update reviews set rev=rev+1 where id=1")
            return agent.Plan(tool="volume", output="report", mentions=False)

        with patch.object(agent, "plan_local", side_effect=update) as call:
            for _ in range(2):
                self.assertEqual(
                    self.c.post(
                        "/api/agent/1", json={"question": "리뷰 분석", "revision": 0}
                    ).status_code,
                    409,
                )
            call.assert_called_once()

    def test_manual_dialogue_matches_delegation(self):
        # The sample's most frequent complaint also has the largest share increase.
        # Cross-checking on this fixture does not imply that the two rankings coincide elsewhere.
        scope = {}
        for question in [
            "다음 주에 꼭 봐야 할 일 두 개만 알려줘",
            "텀블러 포장 주 분류만 보여줘",
            "배송과 섞인 포장 언급도 포함해 줘",
            "물류팀 요청서와 마케팅팀 보류 사유를 각각 써 줘",
        ]:
            manual = (
                self.c.post("/api/ask/1", json=dict(question=question, scope=scope))
                .raise_for_status()
                .json()
            )
            scope = manual["scope"]
        delegated = self.ask()
        for key in [
            "scope",
            "ids",
            "prior",
            "extra",
            "count",
            "then",
            "total",
            "before",
            "documents",
        ]:
            self.assertEqual(manual[key], delegated[key], key)
        self.assertEqual(len(delegated["documents"]), 2)
        self.assertEqual(len(delegated["ids"]), 45)

    def test_frequency_and_growth_diverge(self):
        # A high-volume issue, a fast-growing one, and a sparse 100% spike.
        rows = []
        for product, total, prior, now in [
            ("가방", 20, 9, 10),
            ("접시", 20, 1, 6),
            ("컵", 19, 0, 19),
        ]:
            for day, n in [("2026-12-24", prior), ("2026-12-31", now)]:
                for i in range(total):
                    text = "배송이 늦어요" if i < n else "잘 받았어요"
                    rows.append([str(len(rows)), day, product, 2 if i < n else 5, text])
        with self.app.db() as conn:
            batch = self.app.add(conn, "우선순위", rows, [])

        def run(question):
            return (
                self.c.post(
                    f"/api/agent/{batch}",
                    json=dict(question=question, revision=0, use_model=False),
                )
                .raise_for_status()
                .json()
            )

        by_count = run("가장 많이 반복된 불만 조사만")
        by_growth = run("최근 7일 급증한 불만 조사만")
        self.assertEqual((by_count["scope"]["product"], by_count["count"]), ("컵", 19))
        self.assertEqual(
            (by_growth["scope"]["product"], by_growth["count"]), ("접시", 6)
        )
        changes = self.c.get(f"/api/signals/{batch}").json()["changes"]
        self.assertEqual([p["product"] for p in changes], ["접시", "가방"])
        self.assertAlmostEqual(changes[0]["delta"], 25)
        self.assertAlmostEqual(changes[1]["delta"], 5)
