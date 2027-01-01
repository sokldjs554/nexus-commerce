from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch
import unittest, os, json
from fastapi.testclient import TestClient
import access, market, service, app


class Release(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        patcher = patch.dict(
            os.environ, {"NEXUS_USERS": tmp.name + "/test.private", "NEXUS_TEAM": "0"}
        )
        patcher.start()
        self.addCleanup(patcher.stop)
        storage = patch.object(app, "DB", Path(tmp.name) / "tmp.db")
        storage.start()
        self.addCleanup(storage.stop)
        app.init()
        self.c = TestClient(app.app, headers={"X-Nexus": "1"})
        self.config = dict(days=7, percent=20, count=5, steps=["CS 답변", "개선 요청"])

    def post(self, path, **data):
        return self.c.post("/api/" + path, json=data)

    def test_workflow(self):
        p = self.post("preview/1", **self.config).json()
        count = len([x for x in p["items"] if x["review"]])
        self.assertGreater(count, 0)
        run = lambda: self.post("execute/1", expected=p["expected"], **self.config)
        self.assertEqual(run().json()["created"], count * 2)
        self.assertEqual(run().json()["created"], 0)
        self.assertEqual(len(self.c.get("/api/history/1").json()), 2)
        row = next(x for x in p["items"] if x["review"])
        self.post("review/" + str(row["review"]), rev=0, label="일반", note="검토")
        self.assertEqual(run().status_code, 409)
        self.assertEqual(
            self.post("preview/1", steps=["광고 문구"] * 2).status_code, 422
        )

    def test_tied_categories_follow_label_order(self):
        rows = [
            [str(i), "2026-12-31", "A" if i < 6 else "B", 1,
             "배송이 늦어요" if i < 3 else "포장 파손"]
            for i in range(12)
        ]
        with app.db() as conn:
            batch = app.add(conn, "tie", rows, [])
        items = self.post(f"preview/{batch}", **self.config).json()["items"]
        self.assertEqual(next(x["label"] for x in items if x["product"] == "A"), "배송 지연")

    def test_lab_retains_runs(self):
        initial = self.c.get("/api/lab").json()
        self.assertEqual(initial["history"], [])
        example = {k: initial[k] for k in ("rows", "methods", "ms", "model")}
        with patch("app.evaluate", return_value=example):
            for i in range(21):
                example["model"] = f"test-{i}"
                self.assertTrue(self.post("experiment").is_success)
        app.init()
        lab = self.c.get("/api/lab").json()
        self.assertEqual(lab["model"], "test-20")
        self.assertEqual(len(lab["history"]), 20)
        self.assertEqual(lab["history"][-1]["model"], "test-1")
        self.assertEqual(lab["history"][0]["correct"], example["methods"]["hybrid"]["correct"])
        self.assertIn("first", lab)

    def test_roles(self):
        with patch.dict(os.environ, {"NEXUS_TEAM": "1"}):
            self.assertEqual(self.c.get("/api/state").status_code, 401)
        for role in ["viewer", "editor", "admin"]:
            access.add("test", "local-test-only", role)
            self.assertEqual(self.c.get("/api/state").status_code, 401)
            self.assertTrue(
                self.post("login", name="test", password="local-test-only").is_success
            )
            self.assertEqual(self.c.get("/api/state").status_code, 200)
            self.assertEqual(self.c.get("/api/export/1").is_success, role == "admin")
            self.assertEqual(
                self.post("preview/1", **self.config).is_success, role != "viewer"
            )
            self.assertEqual(
                self.post("approve/999", body="test").status_code,
                404 if role == "admin" else 403,
            )
        self.assertTrue(self.c.get("/api/audit").json())
        self.post("logout")
        self.assertEqual(self.c.get("/api/state").status_code, 401)

    def test_market(self):
        results = self.c.get("/api/market").json()[-1]
        self.assertEqual(len(results["items"]), 2)
        self.assertEqual({x["ml"] for x in results["items"]}, {350, 400})
        item = market.extract(
            '<title>Test 0.5 L</title><script type="application/ld+json">'
            + json.dumps(
                {
                    "@type": "Product",
                    "offers": {
                        "priceCurrency": "KRW",
                        "price": 4000,
                        "priceSpecification": {
                            "priceCurrency": "KRW",
                            "price": 3000,
                            "validForMemberTier": {"name": "member"},
                        },
                    },
                }
            )
            + "</script>",
            "example",
        )
        self.assertEqual([x["unit"] for x in item["prices"]], [600, 800])
        with patch("market.collect", return_value=results):
            self.assertTrue(self.post("market").is_success)
            self.assertEqual(self.post("market").status_code, 429)
            self.assertEqual(len(self.c.get("/api/market").json()), 2)

    def test_cloud_mock(self):
        with patch.dict(
            os.environ, {"NEXUS_CLAUDE_MODEL": "mock", "ANTHROPIC_API_KEY": "test-only"}
        ), patch("httpx.Client.post") as send:
            send.return_value.json.return_value = dict(
                stop_reason="end_turn",
                model="mock",
                content=[{"type": "text", "text": "작성"}],
                usage={"input_tokens": 3, "output_tokens": 2},
            )
            text, src = service.claude("컵", "광고 문구", "일반")
            self.assertEqual(text, "작성")
            self.assertIn("입력 3", src)
            self.assertNotIn("review", str(send.call_args.kwargs["json"]))
