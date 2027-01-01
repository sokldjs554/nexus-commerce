from datetime import date, timedelta
from collections import Counter, defaultdict
from typing import Literal
from pydantic import BaseModel, Field, model_validator
from fastapi import HTTPException
import engine, json

KINDS = ["개선 요청", "CS 답변", "광고 문구"]


class Flow(BaseModel):
    days: Literal[7, 14, 30] = 7
    percent: int = Field(default=20, ge=0, le=100)
    count: int = Field(default=5, ge=1, le=5000)
    steps: list[Literal["개선 요청", "CS 답변", "광고 문구"]] = Field(
        min_length=1, max_length=3
    )

    @model_validator(mode="after")
    def unique(self):
        if len(self.steps) != len(set(self.steps)):
            raise ValueError("중복 단계")
        return self


class Execute(Flow):
    expected: str


def init(c):
    c.executescript("""
    CREATE TABLE IF NOT EXISTS executions(
        id INTEGER PRIMARY KEY,batch INTEGER,actor TEXT,config TEXT,created INTEGER,skipped INTEGER,
        at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS observations(id INTEGER PRIMARY KEY,payload TEXT);
    CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,actor TEXT,method TEXT,route TEXT,status INTEGER,at TEXT DEFAULT CURRENT_TIMESTAMP);
    """)


def plan(c, batch, flow):
    end = c.execute("select max(dt) from reviews where batch=?", (batch,)).fetchone()[0]
    if not end:
        raise HTTPException(404, "데이터가 없습니다.")
    start = str(date.fromisoformat(end) - timedelta(days=flow.days - 1))
    groups = defaultdict(list)
    for row in c.execute(
        "select * from reviews where batch=? and dt>=? order by dt desc,id desc",
        (batch, start),
    ):
        groups[row["product"]].append(row)
    results = []
    for product, rows in groups.items():
        counts = Counter(r["label"] for r in rows if r["label"] != "일반")
        n = sum(counts.values())
        if n < flow.count or 100 * n < flow.percent * len(rows):
            continue
        label = max(counts, key=lambda x: (counts[x], -engine.LABELS.index(x)))
        chosen = next(
            (r for r in rows if r["label"] == label and (r["rev"] or not r["reason"])),
            None,
        )
        results.append(
            dict(
                product=product,
                total=len(rows),
                n=n,
                label=label,
                hits=counts[label],
                review=chosen["id"] if chosen else None,
                rev=chosen["rev"] if chosen else None,
                rid=chosen["rid"] if chosen else None,
            )
        )
    return sorted(results, key=lambda x: -x["n"])


def preview(rows, flow):
    import hashlib

    key = json.dumps(
        [rows, flow.model_dump(exclude={"expected"})], sort_keys=True
    ).encode()
    return dict(items=rows, expected=hashlib.sha256(key).hexdigest())


def execute(c, batch, flow, actor):
    c.execute("begin immediate")
    rows = plan(c, batch, flow)
    if flow.expected != preview(rows, flow)["expected"]:
        raise HTTPException(409, "근거나 조건이 달라졌습니다. 다시 미리 보세요.")
    if not rows or len(rows) > 100:
        raise HTTPException(400, "대상 상품이 1~100개가 되도록 조건을 조정하세요.")
    existing = {
        (x[0], x[1], x[2])
        for x in c.execute(
            "select d.review,d.rev,d.kind from drafts d join reviews r on r.id=d.review where r.batch=?",
            (batch,),
        )
    }
    created = 0
    for item in rows:
        if item["review"] is None:
            continue
        row = c.execute(
            "select * from reviews where id=?", (item["review"],)
        ).fetchone()
        for kind in flow.steps:
            if (row["id"], row["rev"], kind) in existing:
                continue
            c.execute(
                "insert into drafts(review,rev,kind,body,source) values(?,?,?,?,?)",
                (
                    row["id"],
                    row["rev"],
                    kind,
                    engine.mask(engine.draft(row, kind)),
                    "일괄 자동화 · 규칙 템플릿",
                ),
            )
            created += 1
    skipped = len(rows) * len(flow.steps) - created
    c.execute(
        "insert into executions(batch,actor,config,created,skipped) values(?,?,?,?,?)",
        (batch, actor, flow.model_dump_json(exclude={"expected"}), created, skipped),
    )
    return dict(created=created, skipped=skipped)
