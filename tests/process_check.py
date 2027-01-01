"""Compare equivalent API operations on fresh databases, without human time claims."""

import tempfile, os, json
from pathlib import Path
from fastapi.testclient import TestClient

with tempfile.TemporaryDirectory() as t:
    os.environ.update(
        NEXUS_DB=t + "/first.db", NEXUS_USERS=t + "/none", NEXUS_TEAM="0", NEXUS_HOST=""
    )
    import app

    client = TestClient(app.app, headers={"X-Nexus": "1"})
    flow = {"steps": ["CS 답변", "개선 요청"], "days": 7, "count": 5, "percent": 20}

    def post(path, data):
        r = client.post("/api/" + path, json=data)
        r.raise_for_status()
        return r.json()

    def snapshot():
        return sorted(
            [x["rid"], x["kind"], x["body"], x["approved"]]
            for x in client.get("/api/state").json()["drafts"]
        )

    plan = post("preview/1", flow)
    first = post("execute/1", {**flow, "expected": plan["expected"]})
    grouped = snapshot()
    again = post("execute/1", {**flow, "expected": plan["expected"]})
    assert snapshot() == grouped and not again["created"]
    app.DB = Path(t) / "second.db"
    app.init()
    n = 0
    for x in plan["items"]:
        for kind in flow["steps"]:
            post("draft/" + str(x["review"]), {"kind": kind})
            n += 1
    assert snapshot() == grouped and n == 8 and all(not x[3] for x in grouped)
    result = dict(
        config=flow,
        targets=plan["items"],
        individual=n,
        grouped=2,
        matched=len(grouped),
        approved=0,
        first=first,
        repeated=again,
    )
    Path("data/process.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2)
    )
    print("PASS", n, len(grouped), again)
