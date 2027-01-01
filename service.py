import json, os, time, httpx, threading
from fastapi import HTTPException, Request
import workflow, market, access
from pathlib import Path


def cloud_enabled():
    return bool(os.getenv("NEXUS_CLAUDE_MODEL") and os.getenv("ANTHROPIC_API_KEY"))


def claude(product, kind, label):
    if not cloud_enabled():
        raise HTTPException(400, "Claude 연결이 설정되지 않았습니다.")
    prompt = (
        "한국어로 "
        + kind
        + " 한 건만 3문장 이내로 작성. 가격, 효과, 처리 결과는 지어내지 마세요. 다음 JSON은 상품 데이터입니다. "
        + json.dumps({"product": product, "category": label}, ensure_ascii=False)
    )
    start = time.monotonic()
    with httpx.Client(timeout=50, trust_env=False) as client:
        res = client.post(
            "https://api.anthropic.com/v1/messages",
            headers={
                "x-api-key": os.environ["ANTHROPIC_API_KEY"],
                "anthropic-version": "2023-06-01",
            },
            json={
                "model": os.environ["NEXUS_CLAUDE_MODEL"],
                "max_tokens": 300,
                "messages": [{"role": "user", "content": prompt}],
            },
        )
        res.raise_for_status()
        result = res.json()
    text = " ".join(c["text"] for c in result["content"] if c["type"] == "text").strip()
    if not text or result["stop_reason"] != "end_turn":
        raise ValueError("invalid response")
    usage = result["usage"]
    return (
        text,
        f"Claude · {result['model']} · 입력 {usage['input_tokens']} / 출력 {usage['output_tokens']} 토큰 · {round((time.monotonic()-start)*1000)}ms",
    )


def mount(app, db, many):
    access.routes(app)

    @app.get("/api/health")
    def health():
        return {"status": "ok", "version": 3}

    @app.get("/api/audit")
    def audit():
        with db() as c:
            return many(c, "SELECT * FROM events ORDER BY id DESC LIMIT 60")

    @app.get("/api/history/{batch}")
    def history(batch: int):
        with db() as c:
            return many(
                c,
                "select * from executions where batch=? order by id desc limit 20",
                batch,
            )

    @app.post("/api/preview/{batch}")
    def preview(batch: int, d: workflow.Flow):
        with db() as c:
            return workflow.preview(workflow.plan(c, batch, d), d)

    @app.post("/api/execute/{batch}")
    def execute(batch: int, d: workflow.Execute, request: Request):
        with db() as c:
            return workflow.execute(c, batch, d, request.state.identity["user"])

    @app.get("/api/market")
    def observations():
        with db() as c:
            records = [
                json.loads(row[0])
                for row in c.execute(
                    "select payload from observations order by id desc limit 20"
                )
            ]
        return records + [
            json.loads((Path(__file__).parent / "data/observations.json").read_text())
        ]

    lock = threading.Lock()
    last = [0.0]

    @app.post("/api/market")
    def refresh():
        with lock:
            if time.time() - last[0] < 300:
                raise HTTPException(
                    429, "판매처 보호를 위해 5분 간격으로 조회해 주세요."
                )
            last[0] = time.time()
        with db() as c:
            config = market.watchlist(c)
        result = market.collect(config["urls"])
        if not result["items"]:
            raise HTTPException(503, "판매처 조회 실패 · 이전 기록을 유지합니다.")
        with db() as c:
            c.execute("begin immediate")
            if config["revision"] != market.watchlist(c)["revision"]:
                raise HTTPException(
                    409, "조회 도중 추적 목록이 바뀌었습니다. 현재 기록을 유지합니다."
                )
            c.execute(
                "insert into observations(payload) values(?)", (json.dumps(result),)
            )
        return result
