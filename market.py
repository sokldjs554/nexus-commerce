import json, re, html, datetime
from decimal import Decimal
import httpx, os
from pathlib import Path
from fastapi import HTTPException
from pydantic import BaseModel, Field
from concurrent.futures import ThreadPoolExecutor

SOURCES = [
    "https://www.ikea.com/kr/ko/p/" + part + "/"
    for part in (
        "undersoeka-insulated-travel-mug-black-50497272",
        "envaeldig-insulated-travel-mug-stainless-steel-black-40511527",
    )
]


def extract(page, url):
    title = (
        html.unescape(re.search("<title>(.*?)</title>", page, re.S).group(1))
        .split(" - IKEA")[0]
        .strip()
    )
    volume = re.search(r"(\d+(?:\.\d+)?)\s*(cl|ml|l)\b", title, re.I)
    ml = int(Decimal(volume[1]) * {"l": 1000, "cl": 10, "ml": 1}[volume[2].lower()])
    if not 50 <= ml <= 5000:
        raise ValueError("volume")
    for raw in re.findall(
        r"<script[^>]*application/ld\+json[^>]*>(.*?)</script>", page, re.S
    ):
        product = json.loads(raw)
        if product.get("@type") != "Product":
            continue
        offers = product["offers"]
        if isinstance(offers, dict):
            offers = [offers]
        prices = []
        for offer in offers:
            spec = offer.get("priceSpecification", {})
            if isinstance(spec, dict) and spec.get("validForMemberTier"):
                member = spec["validForMemberTier"]["name"]
                if spec.get("priceCurrency") == "KRW":
                    n = int(Decimal(str(spec["price"])))
                    prices.append(
                        dict(
                            price=n,
                            unit=round(n * 100 / ml),
                            until=spec.get("validThrough", "").rstrip("Z"),
                            since=spec.get("validFrom", "").rstrip("Z"),
                            type=member,
                        )
                    )
            entry = offer
            if entry.get("priceCurrency") != "KRW":
                continue
            n = int(Decimal(str(entry["price"])))
            if n <= 0:
                continue
            prices.append(
                dict(
                    price=n,
                    unit=round(n * 100 / ml),
                    until=entry.get("priceValidUntil", ""),
                    since=entry.get("validFrom", ""),
                    type="일반",
                )
            )
        if prices:
            return dict(title=title, url=url, ml=ml, prices=prices)
    raise ValueError("no price")


def collect(urls=None):
    items, errors = [], []

    def fetch(url):
        if not valid_url(url):
            raise ValueError("invalid source")
        with httpx.stream(
            "GET", url, timeout=12, follow_redirects=False, trust_env=False
        ) as r:
            r.raise_for_status()
            buf = bytearray()
            for chunk in r.iter_bytes():
                buf.extend(chunk)
                if len(buf) > 6000000:
                    raise ValueError("page too large")
        return extract(buf.decode("utf-8"), url)

    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = [(url, pool.submit(fetch, url)) for url in (urls or SOURCES)]
        for url, future in futures:
            try:
                items.append(future.result())
            except Exception as e:
                errors.append(dict(url=url, error=type(e).__name__))
    return dict(
        at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        items=items,
        errors=errors,
    )


def valid_url(url):
    return bool(
        re.fullmatch(r"https://www\.ikea\.com/kr/ko/p/[a-z0-9-]{1,140}-[0-9]{8}/", url)
    )


def ready():
    return bool(os.getenv("NAVER_CLIENT_ID") and os.getenv("NAVER_CLIENT_SECRET"))


def search_naver(query):
    if not ready():
        raise HTTPException(503, "네이버 쇼핑 검색 키가 설정되지 않았습니다.")
    try:
        with httpx.Client(timeout=12, trust_env=False) as client:
            res = client.get(
                "https://openapi.naver.com/v1/search/shop.json",
                params={
                    "query": query,
                    "display": 10,
                    "sort": "sim",
                    "exclude": "used:rental:cbshop",
                },
                headers={
                    "X-Naver-Client-Id": os.environ["NAVER_CLIENT_ID"],
                    "X-Naver-Client-Secret": os.environ["NAVER_CLIENT_SECRET"],
                },
            )
            res.raise_for_status()
            found = []
            for item in res.json()["items"]:
                url = item.get("link", "")
                if not re.fullmatch(r"https://[a-zA-Z0-9.-]+/[^\s]*", url):
                    continue
                price = str(item.get("lprice", ""))
                if not price.isdecimal() or int(price) <= 0:
                    continue
                found.append(
                    dict(
                        title=html.unescape(re.sub("<[^>]+>", "", item["title"])),
                        url=url,
                        price=int(price),
                        shop=item["mallName"],
                    )
                )
            return dict(
                at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
                items=found,
                query=query,
            )
    except Exception:
        raise HTTPException(
            503, "네이버 검색 응답을 확인하지 못했습니다. 키와 사용량을 확인하세요."
        )


class Keywords(BaseModel):
    query: str = Field(min_length=2, max_length=80)


class Watch(BaseModel):
    urls: list[str] = Field(min_length=1, max_length=10)
    revision: int = Field(ge=0)


def watchlist(c):
    row = c.execute("select urls,revision from market_watch where id=1").fetchone()
    return dict(
        urls=json.loads(row[0]) if row else SOURCES,
        revision=row[1] if row else 0,
        naver=ready(),
    )


def mount(app, db):
    @app.get("/api/market/sources")
    def get():
        with db() as c:
            return watchlist(c)

    @app.post("/api/market/sources")
    def put(data: Watch):
        urls = [url.strip().rstrip("/") + "/" for url in data.urls]
        if not all(valid_url(u) for u in urls) or len({u[-9:] for u in urls}) != len(
            urls
        ):
            raise HTTPException(
                400,
                "중복 없는 IKEA 코리아 개별 상품 주소를 입력하세요. 쿼리 문자열은 제거하세요.",
            )
        with db() as c:
            c.execute("begin immediate")
            if watchlist(c)["revision"] != data.revision:
                raise HTTPException(409, "목록이 변경되었습니다. 새로고침하세요.")
            c.execute(
                "insert or replace into market_watch(id,urls,revision) values(1,?,?)",
                (json.dumps(urls), data.revision + 1),
            )
            return watchlist(c)

    @app.post("/api/market/search")
    def search(data: Keywords):
        if len(data.query.strip()) < 2:
            raise HTTPException(400, "상품명을 두 글자 이상 입력하세요.")
        return search_naver(data.query.strip())


def respond(c, question, scope):
    q = re.sub(r"\s+", "", question.lower())
    if not re.search(
        "시장조사|경쟁사.*가격|가격비교|판매가비교|시세|경쟁상품|이케아|ikea", q
    ):
        return None
    if re.search("등록해|보내줘|발송해|삭제해|승인해|게시해|전송해", q):
        return dict(
            scope=scope, message="대화에서는 조회만 가능합니다.", marketLink=True
        )
    row = c.execute(
        "select payload from observations order by id desc limit 1"
    ).fetchone()
    data = (
        json.loads(row[0])
        if row
        else json.loads((Path(__file__).parent / "data/observations.json").read_text())
    )
    prices = []
    configured = watchlist(c)["urls"]
    for item in data["items"]:
        if item["url"] not in configured:
            continue
        price = next((p for p in item["prices"] if p["type"] == "일반"), None)
        if price:
            prices.append(
                dict(
                    title=item["title"],
                    url=item["url"],
                    ml=item["ml"],
                    unit=price["unit"],
                    price=price["price"],
                )
            )
    return dict(
        scope=scope,
        marketLink=True,
        offers=prices,
        observed=data["at"],
        message=f"최근 저장된 IKEA 코리아 관측 기록에서 추적 중인 일반가 {len(prices)}개를 찾았어요. 배송비와 회원가는 제외했습니다. 용도와 용량이 다를 수 있어요. 새 조회는 시장 조사에서 실행하세요.",
    )


if __name__ == "__main__":

    data = collect()
    if data["items"]:
        Path("data/observations.json").write_text(
            json.dumps(data, ensure_ascii=False, indent=2)
        )
    print(data)
