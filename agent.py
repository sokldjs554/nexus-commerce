"""Bounded review investigation. Model output selects tools, never SQL or actions."""

from collections import Counter
from datetime import date, timedelta
import json, re, time
from typing import Literal
from urllib.parse import urlparse

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

import conversation as chat
import engine, sales, market


class Job(BaseModel):
    follow_sales: bool = False
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=1500)
    scope: chat.Scope = Field(default_factory=chat.Scope)
    use_model: bool = True
    revision: int = Field(ge=0)
    threshold: int = Field(5, ge=1, le=50)


class Plan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Literal["growth", "volume", "safety", "inspect"]
    output: Literal[
        "auto", "logistics", "marketing", "report", "quality", "support", "none"
    ]
    mentions: bool


OUTPUT = {
    "logistics": ["물류 요청서"],
    "marketing": ["마케팅 검토"],
    "report": ["팀 보고서"],
    "quality": ["상품 기획"],
    "support": ["CS 답변"],
    "none": [],
}
TOOLS = {
    "growth": "증가율 점검",
    "volume": "반복 불만 조사",
    "safety": "안전 신호 점검",
    "inspect": "지정 조건 조사",
}


def plan_local(question):
    if urlparse(engine.API).hostname not in ("localhost", "127.0.0.1", "::1"):
        raise ValueError("local planner required")
    prompt = (
        'Choose tools. JSON only {"tool":"growth","output":"auto","mentions":false}. '
        "tool=growth|volume|safety|inspect. output=auto|logistics|marketing|report|quality|support|none. mentions=true for mixed issues.\n"
        + json.dumps(engine.mask(question)[:480], ensure_ascii=False)
    )
    text, _ = engine.infer(prompt, 44, True)
    return Plan.model_validate_json(text, strict=True)


def scan(rows, s):
    """Rank product/primary-topic pairs, keeping safety independent of primary label."""
    end = date.fromisoformat(max(r["dt"] for r in rows))
    start = (
        end - timedelta(days=s.days - 1)
        if s.days
        else date.fromisoformat(min(r["dt"] for r in rows))
    )
    previous = start - timedelta(days=s.days)
    excluded = set(s.exclude)
    totals = [Counter(), Counter()]
    counts = [Counter(), Counter()]
    alerts = []
    keyword = s.keyword.casefold()
    for r in rows:
        p = r["product"]
        if (
            (s.product and s.product != p)
            or r["id"] in excluded
            or (s.stars and r["stars"] > s.stars)
            or r["dt"] < str(previous)
        ):
            continue
        i = int(r["dt"] < str(start))
        totals[i][p] += 1
        if keyword not in r["text"].casefold():
            continue
        if not i and r["danger"]:
            alerts.append(r["id"])
        if r["label"] == "일반" or (
            s.topic not in ("불만", "전체 리뷰") and r["label"] != s.topic
        ):
            continue
        counts[i][p, r["label"]] += 1
    pairs = []
    for (p, t), n in counts[0].items():
        total = totals[0][p]
        before = totals[1][p]
        then = counts[1][p, t]
        delta = 100 * (n / total - then / before) if before else None
        pairs.append(
            dict(
                product=p,
                topic=t,
                count=n,
                total=total,
                before=before,
                then=then,
                delta=delta,
            )
        )
    return pairs, alerts


def increases(pairs, threshold):
    qualified = [
        p
        for p in pairs
        if min(p["total"], p["before"]) >= 20
        and p["count"] >= 3
        and p["delta"] + 1e-9 >= threshold
    ]
    return sorted(
        qualified, key=lambda x: (-x["delta"], -x["count"], x["product"], x["topic"])
    )


def signal(rows, threshold):
    pairs, alerts = scan(rows, chat.Scope())
    return dict(alerts=alerts, changes=increases(pairs, threshold)[:3])


def choose(question, s, use_model):
    q = re.sub(r"\s+", "", question.lower())
    explicit = None
    if re.search("안전|부상|다친|위험", q):
        explicit = "safety"
    elif s.topic == chat.BOTH:
        explicit = "inspect"
    elif re.search("급증|늘어난|증가|상승|치솟|많아진|악화|튀는", q):
        explicit = "growth"
    elif re.search("반복|가장많|최다|빈번|자주", q):
        explicit = "volume"
    elif s.topic not in ("불만", "전체 리뷰"):
        explicit = "inspect"
    fallback = Plan(tool=explicit or "volume", output="auto", mentions=s.broad)
    source = "규칙 계획"
    plan = fallback
    # Explicit instructions determine the tool sequence without waiting for inference.
    clear_output = bool(
        s.docs
        or re.search(
            "알아서|팀별|담당팀|적절한|필요한문서|분석만|근거만|숫자만|조사만|문서없이|초안없이",
            q,
        )
    )
    if explicit and (clear_output or explicit == "safety"):
        source = "요청 조건으로 바로 실행"
    elif use_model:
        try:
            plan = plan_local(question)
            source = engine.MODEL
        except Exception:
            source = "로컬 모델 연결 또는 형식 오류 · 규칙 계획"
    if explicit:
        plan.tool = explicit
    if plan.tool == "safety" and s.topic not in ("안전 신호", "불만", "전체 리뷰"):
        plan.tool = "inspect"
    plan.mentions = bool(
        (
            s.broad
            or re.search("섞|복합|언급|함께포함", q)
            or (plan.mentions and re.search("넓게|숨은|빠진|놓친", q))
        )
        and not re.search("주분류|대표분류|복합.*(빼|제외)", q)
    )
    if re.search(
        "분석만|근거만|숫자만|조사만|문서없이|초안없이|문서.*필요없|만들지마", q
    ):
        plan.output = "none"
        s.docs = []
    elif s.docs:
        plan.output = "auto"
    elif re.search("알아서|팀별|담당팀|적절한|필요한문서", q):
        plan.output = "auto"
    return plan, source


def auto_docs(topic):
    if topic in ("배송 지연", "포장 파손", "주문 오류", chat.BOTH):
        return ["물류 요청서", "마케팅 검토"]
    if topic == "상품 불량":
        return ["상품 기획", "팀 보고서"]
    if topic == "고객 응대":
        return ["CS 답변", "팀 보고서"]
    return ["팀 보고서"]


def investigate(job, rows):
    start = time.perf_counter()
    q = job.question.strip().lower()
    s = job.scope.model_copy(deep=True)
    s.docs = []
    trace = []

    def log(tool, detail):
        trace.append(dict(tool=tool, detail=detail))

    def finish(result):
        return dict(
            **result,
            agent=dict(
                trace=trace,
                elapsed=round((time.perf_counter() - start) * 1000),
                alerts=alerts,
                threshold=job.threshold,
            ),
        )

    alerts = []

    def stop(text):
        log("실행 보류", text)
        return finish(dict(scope=job.scope, message=text))

    if not q or s.topic not in chat.TOPICS:
        return stop("분석할 업무와 조건을 확인해 주세요.")
    refusal = chat.boundary(q)
    if refusal:
        return stop(refusal)
    products = {r["product"] for r in rows}
    # Explicit reset for a new investigation after drilling down into one issue.
    if re.search(r"(전체|모든)\s*(상품|제품)|전\s*상품", q):
        s.product = ""
        s.topic = "불만"
        s.broad = False
    notice = chat.interpret(q, s, products)
    if notice and notice != chat.UNRECOGNIZED:
        return stop(notice)
    if s.product and s.product not in products:
        return stop("상품이 일치하지 않습니다. 분석 조건을 다시 선택해 주세요.")
    if notice and not re.search(
        "리뷰|업무|담당|처리|우선|살펴|반복|급증|늘어|상승|추이|변화|보고|조사|원인|추천|알아서|맡|대응|해결|기획|브리핑",
        q,
    ):
        return stop(
            "리뷰에서 조사할 문제나 만들 문서를 알려 주세요. 일반적인 질문은 자유 대화를 이용해 주세요."
        )
    plan, source = choose(q, s, job.use_model)
    log("조사 계획", source + " · " + TOOLS[plan.tool])
    pairs, alerts = scan(rows, s)
    log(
        "안전 확인",
        f"선택 범위에서 안전 표현 {len(alerts)}건 발견 · 주 분류와 별도로 확인",
    )
    target = None
    if plan.tool == "growth":
        growth = increases(pairs, job.threshold)
        log(
            "직전 기간 대조",
            f"상품별 양쪽 기간 각각 후기 20건 이상, 현재 주 분류 3건 이상, 비중 +{job.threshold}%p 이상 · {len(growth)}개 해당",
        )
        if growth:
            target = growth[0]
        elif s.days == 0:
            return stop(
                "전체 기간에는 비교할 직전 구간이 없습니다. 최근 7일처럼 기간을 정해 주세요."
            )
        else:
            return stop(
                "증가 기준에 맞는 항목이 없어요. 표본 수와 비교 기간을 확인하거나 ‘반복된 불만’을 요청해 주세요."
            )
    elif plan.tool == "volume":
        if not pairs:
            return stop("현재 범위에 불만으로 분류된 원문이 없습니다.")
        target = max(pairs, key=lambda p: p["count"])
        log("빈도 비교", f"상품과 주 분류 {len(pairs)}개 조합 중 가장 많은 항목 선택")
    elif plan.tool == "safety":
        s.topic = "안전 신호"
    if target:
        s.product = target["product"]
        s.topic = target["topic"]
        log(
            "조사 대상",
            f'{s.product} · {s.topic} · 주 분류 {target["count"]}/{target["total"]}건'
            + (
                f' · 직전 {target["then"]}/{target["before"]}건 ({target["delta"]:+.1f}%p)'
                if target["before"]
                else " · 직전 자료 없음"
            ),
        )
    s.broad = plan.mentions and s.topic in engine.LABELS[:6]
    requested_docs = s.docs
    s.docs = []
    result = chat.answer(chat.Query(scope=s, run=True), rows)
    if not result.get("count"):
        return stop("조건에 맞는 원문이 없어 문서 작성을 중단했어요.")
    ids = set(result["ids"])
    evidence = [r for r in rows if r["id"] in ids]
    if len(evidence) != result["count"] or any(
        s.product and r["product"] != s.product for r in evidence
    ):
        return stop("원문과 집계가 일치하지 않아 중단했습니다.")
    log(
        "원문 대조",
        f'{len(ids)}건 확인 · 추가 후보 {len(result["extra"])}건 · 서로 다른 문장 {len(set(r["text"] for r in evidence))}개',
    )
    docs = requested_docs or (
        auto_docs(s.topic) if plan.output == "auto" else OUTPUT[plan.output]
    )
    if docs:
        if (
            s.topic == "안전 신호"
            or any(r["danger"] for r in evidence)
            or any(
                r["danger"] and r["product"] == s.product and not r["rev"] for r in rows
            )
        ):
            docs = ["팀 보고서"]
            log(
                "안전 검토",
                "원문 또는 같은 상품에 안전 표현이 있어 내부 검토용 보고서로 제한",
            )
        elif not s.product and any(d in docs for d in ["광고 문구", "CS 답변"]):
            return stop("광고나 고객 답변을 작성할 상품을 하나 선택해 주세요.")
        s.docs = docs
        result = chat.answer(chat.Query(scope=s, run=True), rows)
        log("초안 작성", " · ".join(docs) + " · 검토용")
    delta = target["delta"] if target else None
    opening = (
        f'{s.product or "전체 상품"}의 {s.topic} 주 분류 비중이 직전 {s.days}일보다 {delta:.1f}%p 늘었어요.'
        if plan.tool == "growth"
        else f'{s.product or "전체 상품"}에서 {s.topic} 관련 후기 {len(ids)}건을 확인했어요.'
    )
    result["message"] = (
        opening
        + (" 관련 표현까지 포함한 집계는 아래에서 확인하세요." if s.broad else "")
        + (" " + " · ".join(docs) + " 초안을 만들었어요." if docs else "")
    )
    log("실행 범위", "원본 변경, 승인, 발송 없음")
    return finish(result)


def mount(app, db, many):
    from fastapi import Query, Request

    def reviews(batch):
        with db() as c:
            rows = many(
                c,
                "select * from reviews where batch=? order by danger desc,dt desc,id desc",
                batch,
            )
        if not rows:
            raise HTTPException(404, "데이터를 찾지 못했습니다.")
        return rows

    @app.get("/api/signals/{batch}")
    def signals(batch: int, threshold: int = Query(5, ge=1, le=50)):
        result = signal(reviews(batch), threshold)
        with db() as c:
            result["salesRevision"] = sales.context(c, batch)["revision"]
        return result

    @app.post("/api/agent/{batch}")
    def run(batch: int, job: Job, request: Request):
        if request.state.identity["role"] not in ("admin", "editor"):
            raise HTTPException(403, "편집 권한이 필요합니다.")
        if request.state.identity.get("demo"):
            job.use_model = False
        rows = reviews(batch)

        def check_revision(current):
            if sum(r["rev"] for r in current) != job.revision:
                raise HTTPException(
                    409, "검토 내용이 변경됐어요. 새로고침 후 다시 실행하세요."
                )

        check_revision(rows)
        started = time.perf_counter()
        with db() as c:
            c.execute("begin")
            result = sales.respond(
                c, batch, job.question, job.scope, rows, job.follow_sales
            ) or market.respond(c, job.question, job.scope)
        if result:
            detail = result.get("sales")
            if detail:
                trace = [
                    dict(
                        tool="실적 연결",
                        detail=f'{detail["name"]} · #{detail["active"]} · {detail["span"]}',
                    ),
                    dict(
                        tool="주문 대조",
                        detail=f'현재 {detail["now"]["lines"]}행 · 직전 {detail["before"]["lines"]}행 · SKU {len(detail["skus"])}개',
                    ),
                    dict(
                        tool="해석 범위",
                        detail="광고·일반 주문 비교 · 개별 주문과 리뷰 연결 및 인과 추론 제외",
                    ),
                ]
            else:
                trace = [
                    dict(
                        tool="시장 자료" if result.get("marketLink") else "실적 확인",
                        detail="저장 자료 조회 · 외부 전송 없음",
                    )
                ]
            result["agent"] = dict(
                trace=trace,
                elapsed=round((time.perf_counter() - started) * 1000),
                alerts=[],
                threshold=job.threshold,
            )
        else:
            result = investigate(job, rows)
        with db() as c:
            current = many(c, "select rev from reviews where batch=?", batch)
            if (
                result.get("sales")
                and sales.context(c, batch)["revision"] != result["sales"]["revision"]
            ):
                raise HTTPException(409, "실적이 변경됐어요. 다시 조사하세요.")
        check_revision(current)
        return result
