"""Review triage, evidence-based drafts and local inference."""

import re
import json
import os
import time
import httpx

LABELS = [
    "배송 지연",
    "포장 파손",
    "상품 불량",
    "주문 오류",
    "고객 응대",
    "기타 불만",
    "일반",
]
RULES = [
    "배송.{0,6}(느|늦|지연|안 와|안와)|일주일|도착.{0,5}늦|예정일.{0,5}지나|한참|안 왔|소식이 없|기다렸|늦게|지각",
    "포장.{0,7}(부실|엉망|파손|뜯|찢|약)|박스.{0,7}(찌|찢|젖|터|눌|파손|구겨)|완충재|상자.{0,6}(망가|터|눌|찢|찌|구겨)",
    "불량|고장|작동.{0,5}(안|멈)|깨졌|깨져|파손|흠집|금이|긁|누수|새요|샙니다|터졌|찢어|찌그러|변색|냄새|갈라|하자|부러|벌어|금 갔|다쳤|화상|베였",
    "오배송|다른 (색|제품|상품)|누락|빠졌|잘못|하나만|덜 왔|바뀌|빠져",
    "불친절|답변.{0,5}(없|안|늦)|연결.{0,4}안|답이 없|무응답|연락.{0,4}없|상담.{0,5}불만",
    "실망|비싸|별로|아쉬|불편|비쌈|부족|작아요|환불|반품|불만|기대 이하",
]
DANGER = "다쳤|화상|베였|위험|폭발|발화|연기|알레르기|이물질|부상"
BASE = ["배송", "포장|박스", "불량|고장|깨졌", "오배송|누락", "상담|답변", "실망|불편"]
MODEL = os.getenv("NEXUS_MODEL", "qwen2.5:1.5b")
API = os.getenv("NEXUS_OLLAMA", "http://127.0.0.1:11434").rstrip("/")


def signals(text, version=2):
    clean = re.sub(
        "불량이? 없|하자(가|도)? 없|늦지 않|파손(이|도)? 없|깨지지 않", "", text
    )
    hits = [
        i
        for i, pattern in enumerate(RULES if version == 2 else BASE)
        if re.search(pattern, clean if version == 2 else text)
    ]
    if (
        version == 2
        and 1 in hits
        and 2 in hits
        and not re.search("제품|상품|본체|내용물|불량|깨|고장", clean)
    ):
        hits.remove(2)
    return hits


def classify(text, stars, version=2):
    danger = bool(re.search(DANGER, text))
    hits = signals(text, version)
    index = hits[0] if hits else (5 if stars <= 2 else 6)
    reasons = []
    if danger:
        reasons.append("안전 신호")
        if index == 6:
            index = 5
    if len([h for h in hits if h < 5]) > 1:
        reasons.append("복합 이슈")
    if stars >= 4 and index != 6:
        reasons.append("별점 충돌")
    if not hits and stars <= 3:
        reasons.append("단서 부족")
    return LABELS[index], ", ".join(reasons), danger


def mask(s):
    s = re.sub(r"[\w.+-]+@[\w.-]+\.[\w]+", "[메일]", s)
    return re.sub(
        r"(?<!\d)(?:01\d|02|0[3-6]\d)[ .-]?\d{3,4}[ .-]?\d{4}(?!\d)", "[전화]", s
    )


def infer(prompt, limit=160, structured=False):
    start = time.monotonic()
    with httpx.Client(timeout=150, trust_env=False) as client:
        r = client.post(
            API + "/api/generate",
            json=dict(
                model=MODEL,
                stream=False,
                prompt=prompt,
                **({"format": "json"} if structured else {}),
                options=dict(temperature=0, seed=42, num_ctx=2048, num_predict=limit),
            ),
        )
        r.raise_for_status()
        out = r.json()["response"].strip()
        if not out:
            raise ValueError("빈 응답")
    return out, round((time.monotonic() - start) * 1000)


def predict(text):
    prompt = "고객 리뷰의 주된 문제 번호 하나만 답하세요. " + " ".join(
        f"{i}={s}" for i, s in enumerate(LABELS)
    )
    out, ms = infer(
        prompt
        + '\nReturn JSON {"label":integer} only. Input: '
        + json.dumps(text[:500], ensure_ascii=False),
        32,
        True,
    )
    code = json.loads(out)["label"]
    if not re.fullmatch("[0-6]", str(code)):
        raise ValueError("분류 형식")
    return LABELS[int(code)], ms


def draft(row, kind):
    name, label = row["product"], row["label"]
    if kind == "CS 답변":
        return f"안녕하세요. {name}에 대한 의견을 남겨주셔서 감사합니다. " + (
            "사용하면서 느끼신 점을 담당 팀에 전달하겠습니다."
            if label == "일반"
            else f"{label} 관련 불편을 겪으신 점 사과드립니다. 정확한 확인을 위해 비공개 문의로 주문 번호와 당시 상황을 알려주시면 확인 후 안내드리겠습니다."
        )
    if kind == "광고 문구":
        if "텀블러" in name:
            return f"출근길에 챙길 한 잔, {name}. 용량과 크기를 확인해 보세요."
        if "타월" in name:
            return f"욕실에 둘 타월을 찾으세요? {name}의 크기와 소재를 확인하세요."
        return f"오늘의 선택, {name}. 내 일상과 어울릴지 상품 상세에서 확인해 보세요."
    todo = [
        "출고 시각과 택배 인계 시각을 대조하고 지연 구간을 확인",
        "완충재와 박스 규격을 확인하고 포장 낙하 테스트를 진행",
        "동일 생산 로트의 출고 검사 결과를 대조",
        "피킹 기록과 실제 발송 옵션을 대조",
        "문의 접수부터 첫 답변까지의 시간을 점검",
        "유사한 의견을 모아 원인을 확인",
        "반복되는 만족 요인을 확인",
    ]
    return f'[{label}] {name}\n고객 의견  “{row["text"][:180]}”\n요청 사항  {todo[LABELS.index(label)]}해 주세요.\n확인 지표  다음 7일간 같은 유형의 리뷰 비율과 표본 수'


def warnings(body):
    return [
        name
        for name, regex in [
            ("가격·할인 근거 필요", r"\d[\d,]*\s*(원|%|만)|무료|최저가|할인"),
            ("효능·우위 주장", "치료|완치|효능|효과|무조건|최고|1위|유일|보장"),
            ("미확인 조치", "완료|개선했|개선됐|처리했|환불했|해결했|발송했|확정"),
            ("연락처 포함", r"\[전화\]|\[메일\]"),
        ]
        if re.search(regex, body)
    ] + (["연락처 포함"] if mask(body) != body else [])
