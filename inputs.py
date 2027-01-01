import re, random, csv, io, zipfile
from datetime import date, datetime, timedelta
from engine import mask
from openpyxl import load_workbook

HEADER = ["리뷰ID", "날짜", "상품명", "별점", "리뷰"]
PRODUCTS = [
    "데일리 보온 텀블러 600ml",
    "포레스트 핸드워시",
    "클라우드 코튼 타월",
    "버터 머그 세트",
    "리프 캔버스백",
    "모닝 블렌드 200g",
    "우드 트레이",
    "오트밀 그릇",
    "브리즈 룸 스프레이",
    "시그니처 노트",
]
COMMENTS = [
    [
        "주문하고 일주일이 지나서야 받았어요.",
        "금요일까지 필요했는데 배송이 늦었어요.",
        "발송 예정일이 지났는데 소식이 없네요.",
        "배송이 느려서 선물할 날짜를 놓쳤습니다.",
    ],
    [
        "택배 박스가 찌그러져 왔어요. 완충재 좀 넣어 주세요.",
        "상자 모서리가 다 눌려서 선물하기 어렵네요.",
        "포장이 부실해서 상자 안에서 계속 움직여요.",
        "박스가 찢어진 채 도착했어요.",
    ],
    [
        "제품에 흠집이 있습니다. 교환하고 싶어요.",
        "불량으로 보여요. 사진 확인 부탁드려요.",
        "개봉하니 이상한 냄새가 납니다.",
        "표면에 변색이 있네요.",
    ],
    [
        "다른 제품이 왔습니다. 확인 부탁드려요.",
        "두 개 주문했는데 하나만 도착했어요.",
        "주문한 옵션이 누락됐어요.",
    ],
    [
        "교환 관련 문의에 답이 없네요.",
        "상담 연결이 안 됩니다.",
        "문의 후에도 답변이 없어요.",
    ],
    ["기대 이하예요.", "생각보다 비싸네요.", "가격 대비 조금 아쉬워요."],
    [
        "잘 받았어요. 사진이랑 같아요.",
        "선물했는데 만족한다고 하네요!",
        "배송이 빠르고 포장도 꼼꼼합니다.",
        "기대했던 그대로입니다.",
        "재구매할 생각이에요.",
        "무난하게 매일 쓰기 좋습니다.",
    ],
]


def sample():
    rng = random.Random(427)
    rows = []
    for day, count in enumerate(
        [54, 65, 59, 73, 69, 61, 75, 67, 79, 70, 83, 92, 70, 83]
    ):
        for i in range(count):
            product = rng.choices(PRODUCTS, [24, 18, 14, 12, 9, 8, 6, 4, 3, 2])[0]
            label = rng.choices(range(7), [6, 3, 4, 2, 2, 2, 81])[0]
            if day >= 7 and product == PRODUCTS[0] and rng.random() < 0.36:
                label = 1
            text = rng.choice(COMMENTS[label])
            stars = rng.choices(
                [1, 2, 3, 4, 5], [2, 3, 3, 1, 1] if label < 6 else [0, 0, 1, 4, 10]
            )[0]
            if day == 13 and i == 0:
                product, text, stars = (
                    PRODUCTS[3],
                    "머그 손잡이가 부러져서 손을 다쳤어요. 교환 문의에도 답이 없네요.",
                    1,
                )
            if label == 1 and i % 7 == 0:
                text += " 배송도 늦었어요."
            rows.append(
                [
                    f"R{len(rows)+1:04}",
                    str(date(2026, 12, 18) + timedelta(days=day)),
                    product,
                    stars,
                    text,
                ]
            )
    return rows


def cells(data, xlsx, flexible=False):
    if not xlsx:
        try:
            content = data.decode("utf-8-sig")
        except UnicodeError:
            if not flexible:
                raise
            content = data.decode("cp949")
        yield from csv.reader(io.StringIO(content))
        return
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        if (
            sum(x.file_size for x in z.infolist()) > 20_000_000
            or len(z.infolist()) > 200
        ):
            raise ValueError("압축 해제 한도 초과")
    wb = load_workbook(io.BytesIO(data), read_only=True, keep_links=False)
    try:
        if not wb.worksheets:
            raise ValueError("워크시트가 없습니다.")
        yield from wb.worksheets[0].iter_rows(
            values_only=True, max_col=65 if flexible else 5
        )
    finally:
        wb.close()


ALIASES = [
    ("id", "리뷰번호", "후기번호", "후기id", "reviewid", "리뷰id", "번호"),
    (
        "날짜",
        "등록일",
        "작성일",
        "작성일자",
        "구매일",
        "date",
        "작성일시",
        "리뷰작성일",
        "createdat",
        "reviewdate",
    ),
    ("상품", "제품", "품목", "상품명", "제품명", "product", "productname", "sku"),
    ("별점", "평점", "점수", "만족도", "stars", "rating", "score"),
    (
        "리뷰",
        "내용",
        "본문",
        "후기",
        "리뷰내용",
        "후기내용",
        "리뷰본문",
        "구매후기",
        "review",
        "comment",
        "text",
        "reviewtext",
    ),
]


def inspect_columns(data, xlsx):
    rows = cells(data, xlsx, True)
    try:
        names = list(next(rows, []))
    finally:
        rows.close()
    while names and names[-1] is None:
        names.pop()
    if not names or len(names) > 64:
        raise ValueError("첫 줄에 열 이름이 필요합니다. 최대 64열까지 지원합니다.")
    names = [str(n or "")[:80] for n in names]
    keys = [re.sub(r"[\s_-]", "", n.lower()) for n in names]

    def guess(aliases):
        matches = [i for i, k in enumerate(keys) if k in aliases]
        return matches[0] if len(matches) == 1 else -1

    return dict(columns=names, fields=HEADER, mapping=[guess(x) for x in ALIASES])


def parse(data, xlsx=False, mapping=None):
    rows = iter(cells(data, xlsx, mapping is not None))
    header = list(next(rows, []))
    if mapping is None:
        if header != HEADER:
            raise ValueError("열 순서를 확인하세요. " + ", ".join(HEADER))
    elif (
        len(mapping) != 5
        or len(set(mapping)) != 5
        or min(mapping) < 0
        or max(mapping) >= min(len(header), 64)
    ):
        raise ValueError("다섯 항목에 서로 다른 열을 연결하세요.")
    result = []
    errors = []
    ids = set()
    for i, row in enumerate(rows, 2):
        if i > 5001:
            raise ValueError("최대 5,000행까지 지원합니다.")
        try:
            if mapping is not None:
                if max(mapping) >= len(row):
                    raise ValueError("열 개수 오류")
                row = [row[j] for j in mapping]
            if len(row) != 5:
                raise ValueError("열 개수 오류")
            rid, dt, p, n, t = [str(x if x is not None else "").strip() for x in row]
            if not all([rid, dt, p, n, t]):
                raise ValueError("필수 값 누락")
            if rid in ids:
                raise ValueError("중복 ID")
            if len(t) > 1500 or len(p) > 80 or len(rid) > 64:
                raise ValueError("길이 초과")
            if mapping is not None:
                dt = re.sub(r"[./]", "-", dt.split(" ")[0].split("T")[0].rstrip("."))
                n = re.sub(r"(?:\.0|점)$", "", n)
            if n not in "1 2 3 4 5".split():
                raise ValueError("별점 오류")
            try:
                dt = date.fromisoformat(
                    dt.split(" ")[0] if isinstance(row[1], datetime) else dt
                )
            except ValueError:
                raise ValueError("날짜 오류")
            if dt.year < 2000:
                raise ValueError("날짜 범위 오류")
            ids.add(rid)
            result.append([rid, str(dt), mask(p), int(n), mask(t)])
        except ValueError as e:
            errors.append(f"{i}행 · {e}")
    if not result:
        raise ValueError("유효한 행이 없습니다. " + " / ".join(errors[:3]))
    return result, errors


if __name__ == "__main__":
    with open("data/sample.csv", "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(HEADER)
        writer.writerows(sample())
    print(len(sample()))
