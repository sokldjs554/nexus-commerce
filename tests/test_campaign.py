from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch
import os, unittest, campaign, app
from fastapi.testclient import TestClient


class CopyTests(unittest.TestCase):
    def test_units(self):
        cases = [
            ("컵 600ml", "0.6L", True),
            ("컵 600ml", "60cl", True),
            ("컵 600ml", "９００ｍＬ", False),
            ("콩 200g", "0.2kg", True),
            ("콩 200g", "200ml", False),
            ("컵", "1리터", False),
            ("컵", "12시간 보온", False),
        ]
        for name, body, ok in cases:
            with self.subTest(body=body):
                self.assertEqual(
                    not campaign.check(dict(product=name), body, [])["issues"], ok
                )

    def test_product_gate(self):
        with TemporaryDirectory() as t, patch.object(
            app, "DB", Path(t) / "db"
        ), patch.dict(
            os.environ,
            {"NEXUS_USERS": t + "/test.private", "NEXUS_HOST": "", "NEXUS_TEAM": "0"},
        ):
            app.init()
            c = TestClient(app.app, headers={"X-Nexus": "1"})
            with app.db() as conn:
                n = app.add(
                    conn,
                    "테스트",
                    [
                        ["a", "2026-12-12", "컵 600ml", 5, "좋아요"],
                        ["b", "2026-12-13", "컵 600ml", 1, "깨져 손을 다쳤어요"],
                    ],
                    [],
                )
            danger, normal = c.get("/api/state?batch=" + str(n)).json()["reviews"]
            draft = c.post(
                "/api/draft/" + str(normal["id"]), json={"kind": "광고 문구"}
            ).json()
            approve = lambda text: c.post(
                "/api/approve/" + str(draft), json={"body": text}
            )
            self.assertEqual(approve("컵 600ml").status_code, 400)
            self.assertTrue(
                c.post(
                    "/api/review/" + str(danger["id"]),
                    json={"label": "상품 불량", "rev": 0, "note": "안전 사례 확인"},
                ).is_success
            )
            self.assertEqual(approve("컵 900ml").status_code, 400)
            self.assertTrue(approve("컵 0.6L").is_success)
