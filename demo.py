"""One-process, short-lived sandboxes for the public NEXUS sample."""

import json
import re
import secrets
import shutil
import tempfile
import time
from contextvars import ContextVar
from dataclasses import dataclass
from pathlib import Path

from fastapi.responses import JSONResponse

import sales

READ = re.compile(
    r"/api/(?:state|lab|market(?:/sources)?|signals/1|history/1|performance/1)"
)
WRITE = re.compile(
    r"/api/(?:(?:ask|agent|preview|execute)/1|(?:review|draft|check-copy)/[0-9]{1,6})"
)
TTL = 3600
MAX_SESSIONS = 160
COOKIE = "__Host-nexus-demo"


@dataclass
class Visitor:
    path: Path
    seen: float
    requests: int = 0
    running: int = 0


class Demo:
    def __init__(self):
        self.temp = tempfile.TemporaryDirectory(prefix="nexus-demo-")
        self.root = Path(self.temp.name)
        self.seed = self.root / "seed.db"
        self.current = ContextVar("visitor_db", default=None)
        self.visitors = {}
        path = Path(__file__).with_name("RELEASE")
        self.release = path.read_text().strip() if path.exists() else "local"

    def seed_sales(self, c):
        products = {row[0] for row in c.execute("select distinct product from reviews")}
        rows = sales.parse(sales.SAMPLE.read_bytes(), False, products)
        c.execute(
            "insert into sales_files(id,batch,name,payload) values(1,1,?,?)",
            ("모노리빙 가상 실적.csv", json.dumps(rows, ensure_ascii=False)),
        )
        c.execute("insert into sales_links values(1,1,1)")

    def expire(self, now):
        for key, visitor in list(self.visitors.items()):
            if not visitor.running and now - visitor.seen >= TTL:
                visitor.path.unlink(missing_ok=True)
                del self.visitors[key]

    async def handle(self, req, call):
        response = await self.dispatch(req, call)
        response.headers.update(
            {
                "Cache-Control": "no-store",
                "X-Frame-Options": "DENY",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
                "X-Robots-Tag": "noindex, nofollow",
                "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
            }
        )
        return response

    async def dispatch(self, req, call):
        path, method = req.url.path, req.method
        if method in ("GET", "HEAD") and (
            path in ("/", "/index.html", "/api/sample", "/api/performance-sample")
            or re.fullmatch(r"/assets/[A-Za-z0-9_.-]+\.(?:js|css)", path)
        ):
            return await call(req)
        if path == "/api/health" and method in ("GET", "HEAD"):
            return JSONResponse(dict(status="ok", demo=True, release=self.release))
        session = method == "GET" and path == "/api/session"
        write = method == "POST" and WRITE.fullmatch(path)
        if not (session or (method == "GET" and READ.fullmatch(path)) or write):
            return JSONResponse({"detail": "체험판에서 지원하지 않는 기능입니다."}, 403)
        if write:
            length = req.headers.get("content-length", "")
            if (
                req.headers.get("x-nexus") != "1"
                or not re.fullmatch(r"[0-9]{1,5}", length)
                or int(length) > 32768
            ):
                return JSONResponse({"detail": "체험판 요청 형식을 확인하세요."}, 400)
        now = time.monotonic()
        self.expire(now)
        key = req.cookies.get(COOKIE, "")
        visitor = self.visitors.get(key)
        if session:
            if not visitor:
                if len(self.visitors) >= MAX_SESSIONS:
                    return JSONResponse(
                        {
                            "detail": "체험 공간이 모두 사용 중입니다. 잠시 후 다시 시도해 주세요."
                        },
                        503,
                    )
                key = secrets.token_urlsafe(32)
                visitor = Visitor(self.root / (secrets.token_hex(16) + ".db"), now)
                shutil.copyfile(self.seed, visitor.path)
                self.visitors[key] = visitor
            visitor.seen = now
            response = JSONResponse(
                dict(user="체험 사용자", role="editor", team=False, demo=True)
            )
            response.set_cookie(
                COOKIE, key, secure=True, httponly=True, samesite="lax", path="/"
            )
            return response
        if not visitor:
            return JSONResponse(
                {
                    "detail": "체험 세션이 만료됐습니다. 쿠키를 허용한 뒤 새로고침해 주세요."
                },
                409,
            )
        if visitor.running >= 8 or visitor.requests >= 600:
            return JSONResponse({"detail": "체험 요청 한도에 도달했습니다."}, 429)
        if write:
            visitor.requests += 1
        visitor.running += 1
        visitor.seen = now
        req.state.identity = dict(user="demo", role="editor", team=False, demo=True)
        token = self.current.set(visitor.path)
        try:
            return await call(req)
        finally:
            self.current.reset(token)
            visitor.running -= 1
