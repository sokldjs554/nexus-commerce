from engine import classify, predict, LABELS, MODEL
from pathlib import Path
import time, json

# 고정 수기 라벨. 모델 입력에는 정답을 포함하지 않는다.
CASES = [
    (0, 1, "목요일 도착 예정이었는데 아직 소식이 없네요"),
    (0, 2, "배송이 너무 느려요"),
    (0, 4, "마음에 드는데 도착이 사흘 늦었어요"),
    (0, 2, "출발하고 받을 때까지 열흘 걸렸네요"),
    (1, 1, "택배 상자가 다 눌렸습니다"),
    (1, 4, "포장이 부실해서 아쉬워요"),
    (1, 2, "종이 박스가 젖어서 도착했네요"),
    (1, 2, "겉면은 멀쩡한데 안에는 완충재도 없어요"),
    (2, 1, "뚜껑에서 물이 새요"),
    (2, 1, "손잡이가 부러져서 손을 다쳤어요"),
    (2, 2, "두 번 썼는데 벌써 고장"),
    (2, 3, "가장자리 마감에 손을 베였어요"),
    (3, 2, "큰 걸 주문했는데 작은 걸 보냈습니다"),
    (3, 2, "두 개 샀는데 하나만 왔네요"),
    (3, 1, "블루 주문했는데 다른 색입니다"),
    (3, 4, "제품은 좋은데 구성품이 빠졌어요"),
    (4, 2, "상담사 연결이 안 돼요"),
    (4, 1, "교환 문의 일주일째 무응답"),
    (4, 2, "직원이 불친절했어요"),
    (4, 2, "문의 남겨도 답이 없어요"),
    (5, 2, "값이 너무 비싸요"),
    (5, 2, "그냥 별로예요"),
    (5, 1, "딱히 다시 사고 싶지 않아요"),
    (5, 3, "조금 불편합니다"),
    (6, 5, "배송도 빠르고 잘 받았어요"),
    (6, 5, "상담 답변이 친절해서 감동했어요"),
    (6, 4, "포장 꼼꼼하고 불량 없어요"),
    (6, 3, "색상은 사진과 같습니다"),
]


def metrics(rows, key):
    scores = []
    for label in LABELS:
        tp = sum(r[key] == label == r["gold"] for r in rows)
        pred = sum(r[key] == label for r in rows)
        gold = sum(r["gold"] == label for r in rows)
        scores.append(
            dict(
                label=label, p=tp / max(1, pred), r=tp / gold, f=2 * tp / (pred + gold)
            )
        )
    return dict(
        scores=scores,
        correct=sum(r[key] == r["gold"] for r in rows),
        macro=sum(x["f"] for x in scores) / len(scores),
    )


def evaluate(llm=False):
    start = time.perf_counter()
    rows = []
    for i, n, t in CASES:
        v2, reason, danger = classify(t, n)
        row = dict(
            text=t,
            gold=LABELS[i],
            base=classify(t, n, 1)[0],
            rules=v2,
            reason=reason,
            danger=danger,
        )
        if llm:
            row["hybrid"] = v2
            if reason:
                try:
                    row["hybrid"], row["ms"] = predict(t)
                except Exception:
                    row["error"] = True
        rows.append(row)
    return dict(
        rows=rows,
        model=MODEL if llm else "",
        ms=round((time.perf_counter() - start) * 1000, 2),
        methods={
            key: metrics(rows, key)
            for key in (["base", "rules", "hybrid"] if llm else ["base", "rules"])
        },
    )


if __name__ == "__main__":
    import sys

    result = evaluate("--llm" in sys.argv)
    path = Path("data") / ("hybrid.json" if result["model"] else "rules.json")
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print(
        {key: item["correct"] for key, item in result["methods"].items()},
        sum(bool(r.get("error")) for r in result["rows"]),
    )
