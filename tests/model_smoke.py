"""Local, optional integration test. Only synthetic data leaves this process."""

import os, tempfile

with tempfile.TemporaryDirectory() as temp:
    os.environ["NEXUS_DB"] = temp + "/smoke.db"
    from fastapi.testclient import TestClient
    import app

    with TestClient(app.app) as c:
        s = c.get("/api/state").json()
        row = next(
            r
            for r in s["reviews"]
            if "텀블러" in r["product"]
            and r["label"] == "포장 파손"
            and not r["reason"]
        )
        d = c.post(
            "/api/draft/" + str(row["id"]),
            json={"kind": "CS 답변", "llm": True},
            headers={"X-Nexus": "1"},
        )
        draft = c.get("/api/state").json()["drafts"][0]
        print(draft["source"], draft["body"])
        assert d.is_success and s["model"] in draft["source"] and not draft["approved"]
