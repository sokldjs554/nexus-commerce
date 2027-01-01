import json, re, html, datetime
from decimal import Decimal
import httpx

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


def collect():
    items = []
    errors = []
    with httpx.Client(timeout=18, trust_env=False) as client:
        for url in SOURCES:
            try:
                r = client.get(url)
                r.raise_for_status()
                items.append(extract(r.text, url))
            except Exception as e:
                errors.append(dict(url=url, error=type(e).__name__))
    return dict(
        at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        items=items,
        errors=errors,
    )


if __name__ == "__main__":
    from pathlib import Path

    data = collect()
    if data["items"]:
        Path("data/observations.json").write_text(
            json.dumps(data, ensure_ascii=False, indent=2)
        )
    print(data)
