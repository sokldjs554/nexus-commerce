"""상품명에 적힌 수량과 실제 카피의 단위를 대조한다."""

from decimal import Decimal
import re, unicodedata

UNITS = {
    "ml": ("부피", 1),
    "l": ("부피", 1000),
    "cl": ("부피", 10),
    "g": ("무게", 1),
    "kg": ("무게", 1000),
    "리터": ("부피", 1000),
    "밀리리터": ("부피", 1),
    "그램": ("무게", 1),
    "킬로그램": ("무게", 1000),
}


def measures(text):
    text = unicodedata.normalize("NFKC", text).lower()
    values = {}
    for m in re.finditer(
        r"(?<![\d.])((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(밀리리터|리터|킬로그램|그램|ml|cl|kg|l|g)(?![a-z])",
        text,
    ):
        dimension, scale = UNITS[m[2]]
        values[m[0]] = (dimension, Decimal(m[1].replace(",", "")) * scale)
    return values


def check(row, body, unresolved):
    facts = measures(row["product"])
    blocked = []
    for value, measure in measures(body).items():
        if measure not in facts.values():
            blocked.append(f"상품명에 없는 용량·중량 {value}")
    if re.search(r"\d+\s*(시간|분간|일간|배|차단|도씨|°)", body):
        blocked.append("성능·지속 시간 근거 필요")
    if unresolved:
        blocked.append("이 상품의 안전 신호를 먼저 검토하세요.")
    name = row["product"]
    return dict(
        issues=blocked,
        product=name,
        facts=list(facts),
        unresolved=unresolved,
        options=[
            f"{name} · 구매 전 상세 사양을 확인하세요.",
            f"내 일상에 맞을까? {name}의 상세 정보를 살펴보세요.",
        ],
    )


def inspect(c, row, body):
    open_signals = [
        r[0]
        for r in c.execute(
            "select rid from reviews where batch=? and product=? and danger=1 and rev=0 order by id",
            (row["batch"], row["product"]),
        )
    ]
    return check(row, body, open_signals)
