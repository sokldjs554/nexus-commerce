"""Run the deployed API paths with a synthetic database per visitor."""

from concurrent.futures import ThreadPoolExecutor
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

import demo


class PublicDemoTests(TestCase):
    def setUp(self):
        import app

        self.demo = demo.Demo()
        self.addCleanup(self.demo.temp.cleanup)
        self.enterContext(patch.object(app, "DEMO", self.demo))
        self.enterContext(patch.object(app, "DB", self.demo.seed))
        app.init()
        self.app = app.app

    def client(self):
        return TestClient(
            self.app, base_url="https://testserver", headers={"X-Nexus": "1"}
        )

    def test_twenty_separate_visitors(self):
        def edit(i):
            with self.client() as c:
                res = c.get("/api/session").raise_for_status()
                self.assertTrue(res.json()["demo"])
                self.assertIn("HttpOnly", res.headers["set-cookie"])
                self.assertIn("Secure", res.headers["set-cookie"])
                c.post(
                    "/api/review/1",
                    json={"label": "일반", "note": f"check-{i}", "rev": 0},
                ).raise_for_status()
                return c.cookies.get(demo.COOKIE)

        with ThreadPoolExecutor(max_workers=5) as pool:
            cookies = list(pool.map(edit, range(20)))
        self.assertEqual(len(set(cookies)), 20)
        with self.client() as c:
            for i, key in enumerate(cookies):
                c.cookies.clear()
                c.cookies.set(demo.COOKIE, key)
                data = c.get("/api/state").raise_for_status().json()
                self.assertEqual(len(data["reviews"]), 1000)
                self.assertEqual([e["note"] for e in data["logs"]], [f"check-{i}"])
            c.cookies.clear()
            c.get("/api/session").raise_for_status()
            self.assertEqual(c.get("/api/state").json()["logs"], [])
        self.demo.expire(float("inf"))
        self.assertEqual(list(self.demo.root.glob("*.db")), [self.demo.seed])

    def test_public_workflow_and_limits(self):
        with self.client() as c, patch("engine.infer") as model:
            self.assertTrue(c.get("/api/health").json()["demo"])
            self.assertEqual(c.get("/api/state").status_code, 409)
            c.get("/api/session").raise_for_status()
            self.assertEqual(
                c.get("/api/state", headers={"host": "unknown.invalid"}).status_code,
                400,
            )
            for url in [
                "import",
                "experiment",
                "suggest/1",
                "market",
                "market/search",
                "approve/1",
                "performance/1",
                "login",
            ]:
                self.assertEqual(c.post("/api/" + url, json={}).status_code, 403, url)
            for url in ["/api/audit", "/api/export/1", "/docs", "/openapi.json"]:
                self.assertEqual(c.get(url).status_code, 403, url)
            self.assertEqual(
                c.post("/api/ask/1", json={"creative": True}).status_code, 403
            )
            self.assertEqual(
                c.post(
                    "/api/draft/1", json={"llm": True, "kind": "CS 답변"}
                ).status_code,
                403,
            )
            result = (
                c.post(
                    "/api/agent/1",
                    json={
                        "question": "최근 7일 급증한 불만을 찾아 관련 언급까지 확인하고 담당 팀별 초안을 만들어 줘",
                        "revision": 0,
                    },
                )
                .raise_for_status()
                .json()
            )
            self.assertEqual(
                (result["count"], result["total"], len(result["documents"])),
                (45, 132, 2),
            )
            report = (
                c.post("/api/ask/1", json={"question": "텀블러 매출과 반품률"})
                .raise_for_status()
                .json()
            )
            self.assertEqual(report["sales"]["now"]["roas"], 540)
            model.assert_not_called()
            self.demo.expire(float("inf"))
            self.assertEqual(c.get("/api/state").status_code, 409)
