"""Daily order-cohort metrics. Reviews are matched by product and time only."""

import json
import re
from datetime import date, timedelta
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

import inputs
import conversation as chat

HEADER = [
    "날짜",
    "SKU",
    "상품명",
    "유입",
    "캠페인",
    "주문수",
    "반품수",
    "매출",
    "환불액",
    "광고비",
]
SAMPLE = Path(__file__).parent / "data/performance.csv"


def init(c):
    c.executescript("""
    create table if not exists sales_files(
      id integer primary key autoincrement, batch integer not null,
      name text not null, payload text not null, created text default current_timestamp);
    create table if not exists sales_links(
      batch integer primary key, active integer, revision integer not null);
    """)


def number(cell):
    if not re.fullmatch(r"(?:[0-9]{1,11}|[0-9]{1,3}(?:,[0-9]{3}){1,3})(?:\.0)?", cell):
        raise ValueError("금액과 수량은 0 이상의 정수로 입력하세요.")
    value = int(cell.split(".")[0].replace(",", ""))
    if value > 99_999_999_999:
        raise ValueError("금액 또는 수량이 너무 큽니다.")
    return value


def parse(data, xlsx, products):
    rows = iter(inputs.cells(data, xlsx, True))
    header = [str(v or "").strip() for v in next(rows, [])]
    while header and not header[-1]:
        header.pop()
    if len(header) != len(HEADER) or set(header) != set(HEADER):
        raise ValueError("예제 파일과 같은 10개 열이 필요합니다. 열 순서는 자유입니다.")
    indices = [header.index(k) for k in HEADER]
    result = []
    names = {}
    skus = {}
    seen = set()
    for i, row in enumerate(rows, 2):
        if i > 5001:
            raise ValueError("최대 5,000행까지 연결할 수 있습니다.")
        if not any(v is not None and v != "" for v in row):
            continue
        if len(row) < len(HEADER) or any(
            v not in (None, "") for v in row[len(HEADER) :]
        ):
            raise ValueError(f"{i}행 · 열 개수를 확인하세요.")
        cells = [str(row[j] if row[j] is not None else "").strip() for j in indices]
        day, sku, product, source, campaign, *values = cells
        try:
            try:
                day = date.fromisoformat(
                    day.split(" ")[0].replace(".", "-").replace("/", "-")
                ).isoformat()
            except ValueError:
                raise ValueError("날짜 형식은 YYYY-MM-DD입니다.")
            if not product or product not in products:
                raise ValueError("현재 리뷰에 없는 상품명입니다.")
            if not sku or len(sku) > 48 or len(campaign) > 64:
                raise ValueError("SKU 또는 캠페인 이름을 확인하세요.")
            if (
                names.setdefault(sku, product) != product
                or skus.setdefault(product, sku) != sku
            ):
                raise ValueError("SKU와 상품명이 일대일로 일치하지 않습니다.")
            if source not in ("광고", "일반") or (source == "광고") != bool(campaign):
                raise ValueError(
                    "광고 유입은 캠페인이 필요하며 일반 유입은 비워 두세요."
                )
            key = (day, sku, source, campaign)
            if key in seen:
                raise ValueError("같은 날짜·SKU·유입·캠페인이 중복됩니다.")
            seen.add(key)
            orders, returns, gross, refund, spend = map(number, values)
            if (
                returns > orders
                or refund > gross
                or (not orders and gross)
                or (source == "일반" and spend)
            ):
                raise ValueError(
                    "주문·반품, 매출·환불액 또는 일반 유입의 광고비를 확인하세요."
                )
            result.append(
                dict(
                    line=i,
                    day=day,
                    sku=sku,
                    product=product,
                    source=source,
                    campaign=campaign,
                    orders=orders,
                    returns=returns,
                    gross=gross,
                    refund=refund,
                    spend=spend,
                )
            )
        except ValueError as e:
            raise ValueError(f"{i}행 · {e}") from e
    if not result:
        raise ValueError("연결할 실적 행이 없습니다.")
    return result


def summarize(rows):
    out = {
        k: sum(r[k] for r in rows)
        for k in ("orders", "returns", "gross", "refund", "spend")
    }
    out["net"] = out["gross"] - out["refund"]
    out["rate"] = 100 * out["returns"] / out["orders"] if out["orders"] else None
    out["paidNet"] = sum(
        r["gross"] - r["refund"] for r in rows if r["source"] == "광고"
    )
    out["roas"] = 100 * out["paidNet"] / out["spend"] if out["spend"] else None
    out["days"] = len({r["day"] for r in rows})
    out["lines"] = len(rows)
    return out


def compare(rows, end, days):
    end = date.fromisoformat(end)
    start = end - timedelta(days=days - 1)
    previous = start - timedelta(days=days)
    current = [r for r in rows if str(start) <= r["day"] <= str(end)]
    before = [r for r in rows if str(previous) <= r["day"] < str(start)]

    def pair(now, past):
        a, b = summarize(now), summarize(past)
        keys = {(r["sku"], r["source"], r["campaign"]) for r in now + past}
        complete = bool(keys and len(now) == len(past) == len(keys) * days)
        delta = (
            a["rate"] - b["rate"]
            if complete and a["rate"] is not None and b["rate"] is not None
            else None
        )
        return dict(now=a, before=b, complete=complete, delta=delta)

    channels = []
    for source in ["광고", "일반"]:
        channels.append(
            dict(
                name=source,
                **pair(
                    [r for r in current if r["source"] == source],
                    [r for r in before if r["source"] == source],
                ),
            )
        )
    return dict(
        **pair(current, before),
        channels=channels,
        span=f"{start} ~ {end}",
        prior=f"{previous} ~ {start-timedelta(days=1)}",
        days=days,
        lines=[r["line"] for r in current],
        priorLines=[r["line"] for r in before],
    )


def context(c, batch):
    meta = c.execute(
        "select name,(select max(dt) from reviews where batch=?) from batches where id=?",
        (batch, batch),
    ).fetchone()
    if not meta:
        raise HTTPException(404, "리뷰 파일을 찾지 못했습니다.")
    link = c.execute(
        "select active,revision from sales_links where batch=?", (batch,)
    ).fetchone()
    active, revision = link or (None, 0)
    return dict(
        active=active,
        revision=revision,
        end=meta[1],
        sample=batch == 1 and meta[0] == "모노리빙 · 가상 데이터",
    )


def read(c, batch, file_id):
    row = c.execute(
        "select name,payload from sales_files where batch=? and id=?", (batch, file_id)
    ).fetchone()
    if not row:
        raise HTTPException(404, "이 리뷰에 연결된 파일이 아닙니다.")
    return row[0], json.loads(row[1])


def report(c, batch, product="", days=7):
    meta = context(c, batch)
    if not meta["active"]:
        return None
    name, rows = read(c, batch, meta["active"])
    selected = [r for r in rows if not product or r["product"] == product]
    return dict(
        **meta,
        name=name,
        product=product,
        products=sorted({r["product"] for r in rows}),
        skus=sorted({r["sku"] for r in selected}),
        **compare(selected, meta["end"], days),
    )


def summary(result):
    a = result["now"]

    def pct(v):
        return f"{v:.1f}%" if v is not None else "계산 불가"

    parts = [
        f'매출 {a["gross"]:,}원 · 환불액 {a["refund"]:,}원 · 순매출 {a["net"]:,}원',
        f'광고 유입 순매출 {a["paidNet"]:,}원 · 광고비 {a["spend"]:,}원 · ROAS {pct(a["roas"])}',
    ]
    for item in result["channels"]:
        n = item["now"]
        delta = item["delta"]
        change = (
            f" · 직전 대비 {delta:+.1f}%p" if delta is not None else " · 직전 비교 보류"
        )
        parts.append(
            f'{item["name"]} 유입 · 주문 {n["orders"]:,}건 중 반품 {n["returns"]:,}건 ({pct(n["rate"])}){change}'
            if n["lines"]
            else item["name"] + " 유입 자료 없음"
        )
    if not result["complete"]:
        parts.append(
            "비교 기간에 누락된 날짜 또는 유입 구분이 있어 전체 증감을 보류합니다."
        )
    parts.append(
        "SKU·기간 단위 집계입니다. 광고가 반품의 원인인지는 판단할 수 없습니다. 반품 집계 시점, 할인 조건과 유입 구성을 확인하세요."
    )
    return "\n".join(parts)


INTENT = r"매출|반품률|광고비|광고성과|광고효율|반품수|주문수|주문건수|광고.*반품|반품.*광고|roas|환불액|판매실적"


def respond(c, batch, question, scope, rows, follow_sales=False):
    q = re.sub(r"\s+", "", question.lower())
    follow = follow_sales and re.fullmatch(
        r"(?:그럼|그러면|이번엔|이번에는)?(?:최근|지난|직전)?(?:[0-9]+일|전체상품|전상품)(?:은|는|로|으로|도)?(?:비교해줘|비교|다시|보여줘|해줘|요)?[.?!]*",
        q,
    )
    if not follow and not re.search(INTENT, q):
        return None

    def note(text):
        return dict(scope=scope, message=text, salesLink=True)

    if re.search("보내줘|발송해|전송해|등록해|승인해|삭제해|게시해", q):
        return note("실적 조회에서는 발송이나 승인, 원본 변경을 실행하지 않습니다.")
    if re.search(r"재고|이익|전환율|판매량|마진", q):
        return note(
            "실적 파일에는 주문·반품 건수와 매출·환불액·광고비만 있습니다. 원가, 재고, 방문 수나 판매 수량이 필요한 지표는 계산할 수 없어요."
        )
    if not context(c, batch)["active"]:
        return note(
            "리뷰만으로는 판단할 수 없어요. ‘판매 실적’에서 같은 기간의 SKU별 주문·반품·매출·광고비를 먼저 연결해 주세요."
        )
    if re.search(
        r"지난달|이번달|어제|오늘|지난주만|\d+월|\d{4}[-./]|전체기간|\d+주", q
    ):
        return note(
            "리뷰 마지막 날짜 기준 ‘최근 7일’, ‘14일’, ‘30일’ 중 기간을 선택해 주세요."
        )
    s = scope.model_copy(deep=True)
    found = chat.product_matches(question, {r["product"] for r in rows})
    if len(found) > 1:
        return note("상품이 여러 개입니다. 판매 실적 화면에서 상품을 하나 선택하세요.")
    if found:
        s.product = found[0]
    elif re.search("전체상품|전상품|모든상품|전체실적", q):
        s.product = ""
    elif re.search(
        r"^(?!최근|지난|직전|전체|광고|일반|반품|이번|비교|그럼|해당|같은|이상품|이제품|\d+일)[가-힣a-z0-9]+\s+(매출|광고비|반품률|실적)",
        question.lower(),
    ):
        return note("상품을 확인할 수 없어요. 판매 실적에서 정확한 이름을 선택하세요.")
    if len(set(re.findall(r"(\d+)일", q))) > 1:
        return note("한 번에 한 기간을 지정하세요. 같은 길이의 직전 기간과 대조합니다.")
    m = re.search(r"(\d+)일", q)
    if m:
        s.days = int(m[1])
    if s.days not in (7, 14, 30):
        return note("실적은 7일, 14일, 30일 단위로 비교할 수 있습니다.")
    data = report(c, batch, s.product, s.days)
    if not data["now"]["lines"]:
        return note("선택한 상품과 기간에 연결된 실적이 없습니다.")
    if not s.product and {r["product"] for r in rows} != set(data["products"]):
        return note(
            "일부 상품만 연결되어 있어 전체 리뷰와 대조할 수 없어요. 연결한 상품명을 지정하세요."
        )
    s.docs = []
    response = chat.answer(chat.Query(scope=s, run=True), rows)
    if not response.get("summary"):
        return note("기존 리뷰 조건을 확인하세요.")
    body = summary(data)
    if data["now"]["days"] < s.days:
        body += f'\n최근 {s.days}일 중 {data["now"]["days"]}일의 기록만 있습니다.'
    response.update(
        sales=data,
        message=body,
        tasks=[],
        documents=[
            dict(
                title="판매 실적 메모",
                body=body
                + "\n동일 기간 리뷰 조건은 실적의 분모에 적용하지 않았습니다.",
                source=f'{s.product or "연결 상품 전체"} · {data["name"]} · 실적 #{data["active"]} · {data["span"]} · {data["now"]["lines"]}행',
            )
        ],
    )
    return response


class Selection(BaseModel):
    active: int | None
    revision: int = Field(ge=0)


def mount(app, db):
    @app.get("/api/performance-sample")
    def example():
        return FileResponse(SAMPLE, filename="performance.csv")

    @app.get("/api/performance/{batch}")
    def get(batch: int, product: str = "", days: int = 7):
        if days not in (7, 14, 30):
            raise HTTPException(400, "기간 오류")
        with db() as c:
            c.execute("begin")
            meta = context(c, batch)
            files = [
                dict(x)
                for x in c.execute(
                    "select id,name,created from sales_files where batch=? order by id desc",
                    (batch,),
                )
            ]
            data = report(c, batch, product, days)
            if data:
                _, rows = read(c, batch, meta["active"])
                ids = set(data["lines"] + data["priorLines"])
                data["rows"] = [r for r in rows if r["line"] in ids]
            return dict(**meta, files=files, report=data)

    def activate(c, batch, file_id, revision):
        if context(c, batch)["revision"] != revision:
            raise HTTPException(409, "실적 연결이 변경됐어요. 새로고침하세요.")
        c.execute(
            "insert or replace into sales_links(batch,active,revision) values(?,?,?)",
            (batch, file_id, revision + 1),
        )

    @app.post("/api/performance/{batch}/select")
    def select(batch: int, d: Selection):
        with db() as c:
            c.execute("begin immediate")
            if d.active is not None:
                read(c, batch, d.active)
            activate(c, batch, d.active, d.revision)
        return True

    @app.post("/api/performance/{batch}")
    async def upload(
        batch: int,
        request: Request,
        revision: int,
        name: str = "",
        preview: bool = True,
        demo: bool = False,
    ):
        raw = bytearray()
        async for chunk in request.stream():
            raw.extend(chunk)
            if len(raw) > 5_000_000:
                raise HTTPException(413, "5MB 초과")
        with db() as c:
            meta = context(c, batch)
            products = {
                row[0]
                for row in c.execute(
                    "select distinct product from reviews where batch=?", (batch,)
                )
            }
        if demo:
            if not meta["sample"]:
                raise HTTPException(
                    400, "가상 실적은 기본 리뷰에만 연결할 수 있습니다."
                )
            raw = SAMPLE.read_bytes()
            name = "모노리빙 가상 실적.csv"
        if not name.lower().endswith((".csv", ".xlsx")):
            raise HTTPException(400, "CSV 또는 XLSX를 선택하세요.")
        try:
            rows = parse(bytes(raw), name.lower().endswith(".xlsx"), products)
        except ValueError as e:
            raise HTTPException(400, str(e)[:180])
        except Exception:
            raise HTTPException(400, "파일 형식이나 인코딩을 확인하세요.")
        if not any(r["day"] <= meta["end"] for r in rows):
            raise HTTPException(400, "모든 실적이 리뷰 기준일 이후입니다.")
        if preview:
            return dict(
                name=name[:100],
                count=len(rows),
                products=len({r["sku"] for r in rows}),
                start=min(r["day"] for r in rows),
                end=max(r["day"] for r in rows),
                ignored=sum(r["day"] > meta["end"] for r in rows),
            )
        payload = json.dumps(rows, ensure_ascii=False)
        with db() as c:
            c.execute("begin immediate")
            existing = c.execute(
                "select id from sales_files where batch=? and payload=? and name=?",
                (batch, payload, name[:100]),
            ).fetchone()
            fid = (
                existing[0]
                if existing
                else c.execute(
                    "insert into sales_files(batch,name,payload) values(?,?,?)",
                    (batch, name[:100], payload),
                ).lastrowid
            )
            activate(c, batch, fid, revision)
        return fid
