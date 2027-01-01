from tempfile import TemporaryDirectory
import os, unittest, io
from openpyxl import Workbook
from fastapi.testclient import TestClient

tmp = TemporaryDirectory()
os.environ["NEXUS_DB"] = tmp.name + "/checks.db"
import app
from engine import classify, warnings
from inputs import HEADER, parse

client = TestClient(app.app)
headers = {"X-Nexus": "1"}


def post(url, **data):
    return client.post("/api/" + url, json=data, headers=headers)


class Test(unittest.TestCase):
    def test_sample(self):
        rows = client.get("/api/state").json()["reviews"]
        self.assertEqual(len(rows), 1000)
        self.assertEqual(len([x for x in rows if x["danger"]]), 1)
        self.assertEqual(client.post("/api/experiment").status_code, 403)

    def test_first_sheet_even_if_another_is_active(self):
        book = Workbook()
        for i, sheet in enumerate([book.active, book.create_sheet()]):
            sheet.append(HEADER)
            sheet.append([f"id{i}", "2026-12-31", f"상품{i}", 5, "좋아요"])
        book.active = 1
        f = io.BytesIO()
        book.save(f)
        rows, errors = parse(f.getvalue(), True)
        self.assertFalse(errors)
        self.assertEqual([row[0] for row in rows], ["id0"])

    def test_input(self):
        f = io.BytesIO()
        book = Workbook()
        sheet = book.active
        sheet.append(HEADER)
        row = ["abc", "2026-12-12", "가방", 4, "010-1234-5678 a@x.com"]
        sheet.append(row)
        sheet.append(row)
        sheet.append(["def", "bad date", *row[2:]])
        book.save(f)
        valid, errors = parse(f.getvalue(), True)
        self.assertEqual(len(errors), 2)
        self.assertEqual(valid[0][-1], "[전화] [메일]")
        self.assertEqual(
            client.post(
                "/api/import?name=a.xlsx", content=b"bad", headers=headers
            ).status_code,
            400,
        )

    def test_workflow(self):
        csv = ",".join(HEADER) + "\n=abc,2026-12-12,컵,5,불량이에요"
        bid = client.post(
            "/api/import?name=demo.csv", content=csv.encode(), headers=headers
        ).json()

        def state():
            return client.get("/api/state?batch=" + str(bid)).json()

        r = state()["reviews"][0]
        self.assertTrue(r["reason"])

        def create():
            return "approve/" + str(
                post("draft/" + str(r["id"]), kind="CS 답변").json()
            )

        def save(rev):
            return post(
                "review/" + str(r["id"]), label="상품 불량", note="원문 확인", rev=rev
            )

        self.assertEqual(post("draft/" + str(r["id"]), kind="CS 답변").status_code, 400)
        self.assertTrue(save(0).is_success)
        self.assertEqual(save(0).status_code, 409)
        url = create()
        self.assertTrue(save(1).is_success)
        self.assertEqual(post(url, body="답변").status_code, 409)
        url = create()
        self.assertEqual(post(url, body="100% 효과 보장").status_code, 400)
        self.assertTrue(post(url, body="답변 초안").is_success)
        self.assertEqual(post(url, body="중복 승인").status_code, 409)
        export = lambda: client.get("/api/export/" + str(bid)).text
        self.assertIn("'=abc", export())
        self.assertTrue(save(2).is_success)
        self.assertNotIn("답변 초안", export())
        self.assertEqual(len(state()["logs"]), 3)

    def test_rules(self):
        self.assertIn("안전", classify("손을 다쳤어요", 5)[1])
        self.assertTrue(warnings("최저가 5,000원"))
        self.assertEqual(classify("배송 빨라요", 5)[0], "일반")
        self.assertEqual(len(app.lab()["rows"]), 28)
