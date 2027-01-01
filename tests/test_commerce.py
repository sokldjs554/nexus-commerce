"""Commerce data checks use disposable reviews and never call a provider."""

import io
import os
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from openpyxl import Workbook

import access, market, sales

ITEM = "데일리 보온 텀블러 600ml"
BASE = "/api/performance/1"
WATCH = "/api/market/sources"
QUESTION = ITEM + " · 최근 7일 매출과 광고비, 반품률 비교"


class CommerceTests(unittest.TestCase):
    def setUp(self):
        tmp = self.enterContext(TemporaryDirectory())
        path = Path(tmp) / "test.db"
        self.enterContext(
            patch.dict(
                os.environ,
                NEXUS_DB=str(path),
                NEXUS_TEAM="0",
                NEXUS_HOST="",
                NEXUS_USERS=tmp + "/missing",
                NAVER_CLIENT_ID="",
                NAVER_CLIENT_SECRET="",
            )
        )
        import app

        self.enterContext(patch.object(app, "DB", path))
        app.init()
        self.c = self.enterContext(TestClient(app.app, headers={"X-Nexus": "1"}))

    def link(self, revision=0):
        return self.c.post(BASE + f"?revision={revision}&demo=true&preview=false")

    def ask(self, question=QUESTION, agent=False, **kwargs):
        route = "/api/agent/1" if agent else "/api/ask/1"
        body = dict(revision=0, use_model=False) if agent else {}
        return (
            self.c.post(route, json=dict(body, question=question, **kwargs))
            .raise_for_status()
            .json()
        )

    def test_preview_conflicts_rollback_and_deduplication(self):
        self.assertEqual(
            self.c.get("/api/performance-sample").content, sales.SAMPLE.read_bytes()
        )
        self.assertEqual(
            self.c.post(BASE + "?revision=0&demo=true").json()["count"], 280
        )
        self.assertFalse(self.c.get(BASE).json()["files"])
        fid = self.link().raise_for_status().json()
        self.assertEqual(self.link().status_code, 409)
        self.assertEqual(self.link(1).json(), fid)
        self.assertEqual(len(self.c.get(BASE).json()["files"]), 1)
        for rev, active in enumerate((None, fid), 2):
            self.c.post(
                BASE + "/select", json=dict(active=active, revision=rev)
            ).raise_for_status()
            self.assertEqual(self.c.get(BASE).json()["active"], active)
        self.assertEqual(self.c.get("/api/signals/1").json()["salesRevision"], 4)

    def test_totals_and_conversation_match(self):
        self.assertTrue(self.ask()["salesLink"])
        self.link().raise_for_status()
        result = self.c.get(BASE, params=dict(product=ITEM)).json()["report"]
        self.assertEqual(len(result.pop("rows")), 28)
        self.assertTrue(result["complete"])
        a = result["now"]
        self.assertEqual(
            [a[k] for k in ("orders", "returns", "net", "paidNet", "spend", "roas")],
            [420, 35, 9240000, 6048000, 1120000, 540],
        )
        self.assertAlmostEqual(result["channels"][0]["delta"], 20 / 3)
        self.assertEqual(result["channels"][1]["delta"], 0)
        for use_agent in [True, False]:
            reply = self.ask(agent=use_agent)
            self.assertEqual(reply["sales"], result)
            self.assertIn("원인", reply["message"])
            self.assertEqual(reply["total"], 132)
            self.assertEqual(len(reply["documents"]), 1)
        self.assertNotIn("sales", self.ask("오늘 매출"))
        self.assertNotIn("sales", self.ask("냉장고 반품률"))
        self.assertNotIn("sales", self.ask("매출 보고서 발송해", agent=True))

    def test_period_followup(self):
        self.link().raise_for_status()
        for delegate in (True, False):
            first = self.ask(agent=delegate)
            next_answer = self.ask(
                "그럼 14일은?", agent=delegate, follow_sales=True, scope=first["scope"]
            )
            self.assertEqual(next_answer["sales"]["product"], ITEM)
            self.assertEqual(next_answer["sales"]["days"], 14)
            self.assertIsNone(next_answer["sales"]["delta"])
            self.assertNotIn("sales", self.ask("7일과 14일 매출 비교", agent=delegate))
            self.assertNotIn("sales", self.ask("매출과 이익", agent=delegate))

    def test_partial_data_and_zero_denominators(self):
        header = ",".join(sales.HEADER)
        line = f"2026-12-31,A,{ITEM},일반,,0,0,0,0,0"
        data = (header + "\n" + line).encode("cp949")
        self.c.post(
            BASE + "?revision=0&name=orders.csv&preview=false", content=data
        ).raise_for_status()
        r = self.c.get(BASE, params=dict(product=ITEM)).json()["report"]
        self.assertFalse(r["complete"])
        self.assertIsNone(r["delta"])
        self.assertIsNone(r["now"]["roas"])
        self.assertIsNone(r["now"]["rate"])
        self.assertNotIn("sales", self.ask("전체 상품 매출"))
        self.assertIn("비교 보류", self.ask()["message"])

    def test_reordered_excel(self):
        wb = Workbook()
        wb.active.append(sales.HEADER[::-1])
        wb.active.append(
            [date(2026, 12, 31), "A", ITEM, "광고", "프로모션", 10, 1, 1000, 100, 200][
                ::-1
            ]
        )
        stream = io.BytesIO()
        wb.save(stream)
        r = self.c.post(
            BASE + "?revision=0&name=source.xlsx", content=stream.getvalue()
        )
        self.assertEqual(r.raise_for_status().json()["count"], 1)

    def test_bad_rows_rejected_before_write(self):
        header = ",".join(sales.HEADER)
        line = f"2026-12-31,A,{ITEM},광고,프로모션,3,1,300,100,20"
        for invalid in (
            line,
            line.replace("3,1", "0,1"),
            line.replace("300,100", "300,400"),
            line.replace(ITEM, "기타"),
            line.replace("프로모션", ""),
            line.replace(",A,", ",B,"),
        ):
            r = self.c.post(
                BASE + "?revision=0&name=source.csv&preview=false",
                content="\n".join([header, line, invalid]).encode(),
            )
            self.assertEqual(r.status_code, 400)
            self.assertIn("3행", r.json()["detail"])
        self.assertFalse(self.c.get(BASE).json()["files"])

    def test_admin_only_writes(self):
        for role in ("viewer", "editor"):
            with patch.object(
                access, "who", return_value=dict(user="test", role=role, team=True)
            ):
                self.assertEqual(self.link().status_code, 403)
                self.assertEqual(
                    self.c.post(
                        WATCH, json=dict(urls=market.SOURCES, revision=0)
                    ).status_code,
                    403,
                )
                self.assertEqual(
                    self.c.post(
                        "/api/market/search", json=dict(query="머그")
                    ).status_code,
                    403,
                )

    def test_watchlist_and_saved_observations(self):
        self.assertFalse(self.c.get(WATCH).json()["naver"])
        self.assertEqual(len(self.ask("시장 조사", agent=True)["offers"]), 2)
        first = market.SOURCES[0]
        for urls in [
            [first, first],
            [first.replace("www.ikea.com", "example.org")],
            [first + "?x=1"],
        ]:
            self.assertEqual(
                self.c.post(WATCH, json=dict(urls=urls, revision=0)).status_code, 400
            )
        body = dict(urls=[first], revision=0)
        self.c.post(WATCH, json=body).raise_for_status()
        self.assertEqual(self.c.post(WATCH, json=body).status_code, 409)
        self.assertEqual([x["url"] for x in self.ask("시장 조사")["offers"]], [first])

    def test_naver_search_and_missing_key(self):
        self.assertEqual(
            self.c.post("/api/market/search", json=dict(query="머그")).status_code, 503
        )
        item = dict(
            title="<b>머그</b> &amp; 컵",
            link="https://example.org/item",
            lprice="5000",
            mallName="판매처",
        )
        response = Mock()
        response.json.return_value = dict(
            items=[item, dict(item, link="javascript:bad"), dict(item, lprice="0")]
        )
        with patch.dict(
            os.environ, NAVER_CLIENT_ID="mock-id", NAVER_CLIENT_SECRET="mock-secret"
        ), patch("market.httpx.Client.get", return_value=response) as fetch:
            result = market.search_naver("머그")
            self.assertEqual(fetch.call_args.kwargs["params"]["query"], "머그")
            self.assertEqual(
                fetch.call_args.kwargs["headers"]["X-Naver-Client-Secret"],
                "mock-secret",
            )
            self.assertNotIn("mock-secret", str(result))
            self.assertEqual([x["title"] for x in result["items"]], ["머그 & 컵"])
