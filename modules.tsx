import { browserStorage } from "./storage";
import React, { useState, useRef } from "react";
import { Clock3, ArrowRight, Download, Plus, Trash2 } from "lucide-react";
import { fmt, pct } from "./analytics";

type Example = { text: string; rules: string; gold: string; reason: string };
type TrialRow = Example & { method: string; answer: string; ms: number };
function shuffle<T>(a: T[]) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function Trial({ rows, labels }: { rows: Example[]; labels: string[] }) {
  const [items, start] = useState<(Example & { method: string })[]>([]);
  const [done, save] = useState<TrialRow[]>([]);
  const scope = document.documentElement.dataset.scope || "";
  const key = scope + "nx.trials";
  const legacyKey = scope + "nx.last";
  const [sessions, setSessions] = useState<{ at: string; rows: TrialRow[] }[]>(
    () => {
      const saved = browserStorage().getItem(key);
      if (saved) return JSON.parse(saved);
      const previous = JSON.parse(browserStorage().getItem(legacyKey) || "[]");
      return previous.length === 14 ? [{ at: "", rows: previous }] : [];
    },
  );
  const record = sessions[0]?.rows ?? [];
  const [answer, choose] = useState("");
  const timer = useRef(0);
  const current = items[done.length];
  function begin() {
    const groups = [[], []] as Example[][];
    labels.forEach((l) => {
      const selected = shuffle(rows.filter((r) => r.gold === l));
      groups[0].push(selected[0]);
      groups[1].push(selected[1]);
    });
    const order = shuffle(["직접 분류", "규칙 보조"]);
    const plan = groups.flatMap((g, i) =>
      shuffle(g).map((r) => ({ ...r, method: order[i] })),
    );
    start(plan);
    save([]);
    choose(plan[0].method === "규칙 보조" ? plan[0].rules : "");
    timer.current = performance.now();
  }
  function next() {
    if (!answer) return;
    const updated = [
      ...done,
      { ...current, answer, ms: Math.round(performance.now() - timer.current) },
    ];
    save(updated);
    const following = items[updated.length];
    if (!following) {
      const history = [
        { at: new Date().toISOString(), rows: updated },
        ...sessions,
      ].slice(0, 20);
      setSessions(history);
      browserStorage().setItem(key, JSON.stringify(history));
      browserStorage().removeItem(legacyKey);
    }
    choose(following?.method === "규칙 보조" ? following.rules : "");
    timer.current = performance.now();
  }
  function stats(method: string, set = record) {
    const rows = set.filter((r) => r.method === method);
    return {
      seconds: rows.reduce((sum, r) => sum + r.ms, 0) / 1000,
      correct: rows.filter((x) => x.answer === x.gold).length,
    };
  }
  const a = stats("직접 분류"),
    b = stats("규칙 보조");
  return (
    <div className="panel">
      <h2>
        <Clock3 />
        검토 시간 측정 <span className="spacer" />
        {!current && (
          <button onClick={begin}>
            14건 실험 시작 <ArrowRight />
          </button>
        )}
      </h2>
      {current ? (
        <article>
          <b>
            {done.length + 1} / 14 · {current.method}
          </b>
          <h3>{current.text}</h3>
          <p>
            {current.method === "규칙 보조"
              ? "추천 분류가 미리 선택되어 있습니다. 필요하면 바꾸세요."
              : "원문에서 주된 문제 하나를 선택하세요."}
          </p>
          <div className="row">
            <select value={answer} onChange={(e) => choose(e.target.value)}>
              <option value="">분류 선택</option>
              {labels.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
            <button className="primary" disabled={!answer} onClick={next}>
              확정 후 다음
            </button>
            <button onClick={() => start([])}>중단</button>
          </div>
        </article>
      ) : (
        <>
          <p>
            유형별로 서로 다른 예시를 하나씩 배정해 7건씩 비교합니다. 진행
            순서는 무작위입니다. 시작부터 클릭까지의 경과 시간에 대기와 휴식이
            포함되니 한 번에 진행하세요.
          </p>
          {record.length === 14 ? (
            <article>
              <b>이 브라우저의 마지막 실험</b>
              <p>
                직접 분류　{a.seconds.toFixed(1)}초 · 정답 {a.correct}/7　　규칙
                보조　{b.seconds.toFixed(1)}초 · 정답 {b.correct}/7
              </p>
              <p>
                보조 방식에서 {Math.abs(a.seconds - b.seconds).toFixed(1)}초{" "}
                {b.seconds <= a.seconds ? "단축" : "증가"} · 사례 난이도와 학습
                효과가 있어 일반화할 수 없습니다.
              </p>
              <details>
                <summary>
                  누적 비교 · {sessions.length}회 · 방식별 {sessions.length * 7}
                  건
                </summary>
                <p>
                  이 브라우저에서 완료한 최근 20회 기준입니다. 같은 예시가 여러
                  번 나올 수 있습니다.
                </p>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>완료 시각</th>
                        <th>직접 분류</th>
                        <th>규칙 보조</th>
                        <th>정답 수 변화</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sessions.map(({ at, rows }) => {
                        const direct = stats("직접 분류", rows),
                          assisted = stats("규칙 보조", rows);
                        const delta = assisted.correct - direct.correct;
                        return (
                          <tr key={at}>
                            <td>
                              {at
                                ? new Date(at).toLocaleString("ko-KR")
                                : "이전 기록"}
                            </td>
                            <td>
                              {direct.seconds.toFixed(1)}초 · {direct.correct}/7
                            </td>
                            <td>
                              {assisted.seconds.toFixed(1)}초 ·{" "}
                              {assisted.correct}/7
                            </td>
                            <td>
                              {delta > 0 ? "+" : ""}
                              {delta}건
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <a
                  className="button"
                  href={
                    "data:application/json;charset=utf-8," +
                    encodeURIComponent(JSON.stringify(sessions, null, 2))
                  }
                  download="trials.json"
                >
                  <Download /> 전체 기록
                </a>
              </details>
              <div className="row">
                <a
                  className="button"
                  href={
                    "data:application/json;charset=utf-8," +
                    encodeURIComponent(JSON.stringify(record, null, 2))
                  }
                  download="trial.json"
                >
                  <Download />
                  측정 기록
                </a>
                <button
                  onClick={() => {
                    if (
                      !confirm(
                        "이 브라우저의 검토 시간 기록을 모두 삭제할까요?",
                      )
                    )
                      return;
                    setSessions([]);
                    browserStorage().removeItem(key);
                    browserStorage().removeItem(legacyKey);
                  }}
                >
                  전체 기록 삭제
                </button>
              </div>
            </article>
          ) : (
            <small>
              미측정 · 완료한 최근 20회 기록을 이 브라우저에 저장합니다.
            </small>
          )}
        </>
      )}
    </div>
  );
}

type Item = {
  name: string;
  price: number;
  shipping: number;
  volume: number;
  source: string;
  dt: string;
};
const items: Item[] = [
  {
    name: "모노리빙 텀블러",
    price: 24000,
    shipping: 0,
    volume: 600,
    source: "가상 자사몰",
    dt: "2026-12-31",
  },
  {
    name: "비교 상품 A",
    price: 18900,
    shipping: 3000,
    volume: 500,
    source: "가상 오픈마켓",
    dt: "2026-12-31",
  },
  {
    name: "비교 상품 B",
    price: 22900,
    shipping: 0,
    volume: 650,
    source: "가상 브랜드몰",
    dt: "2026-12-31",
  },
];
const unit = (x: Item) => ((x.price + x.shipping) * 100) / x.volume;
export function Market({ batch }: { batch: number }) {
  const key = document.documentElement.dataset.scope + "nx.market." + batch;
  const [list, set] = useState<Item[]>(
    () =>
      JSON.parse(browserStorage().getItem(key) || "null") ??
      (batch === 1 ? items : []),
  );
  function update(next: Item[]) {
    set(next);
    browserStorage().setItem(key, JSON.stringify(next));
  }
  const others = list.slice(1);
  const mean = others.reduce((v, r) => v + unit(r), 0) / others.length;
  const diff = list.length > 1 ? (unit(list[0]) / mean - 1) * 100 : 0;
  return (
    <>
      <div className="panel">
        <h2>용량별 실구매가 비교</h2>
        <p>
          첫 번째 행이 기준 상품입니다. 동일 품목의 고정 배송비를 포함해 100mL당
          가격을 계산합니다. 관측일, 할인 조건과 재질 차이를 확인하세요.
        </p>
        {list.length > 1 && (
          <article>
            <b>기준가 {fmt(Math.round(unit(list[0])))}원 / 100mL</b>　비교 상품{" "}
            {others.length}개의 평균 {fmt(Math.round(mean))}원 대비{" "}
            {pct(Math.abs(diff))}{" "}
            {diff > 0 ? "높음" : diff < 0 ? "낮음" : "동일"}
            <p>
              가격 차이만으로 가격을 변경하기 전에 용량과 구성 차이를 상세
              페이지에 명시하고 구매 전환율을 비교해 보세요.
            </p>
          </article>
        )}
        <div className="scroll comparePrices">
          <table>
            <thead>
              <tr>
                {[
                  "상품",
                  "관측일",
                  "출처",
                  "판매가",
                  "배송비",
                  "용량",
                  "100mL당",
                  "삭제",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((x, i) => (
                <tr key={i}>
                  <td>
                    {i === 0 && <em>기준</em>} {x.name}
                  </td>
                  <td data-label="관측일">{x.dt}</td>
                  <td data-label="출처">{x.source}</td>
                  <td data-label="판매가">{fmt(x.price)}원</td>
                  <td data-label="배송비">{fmt(x.shipping)}원</td>
                  <td data-label="용량">{x.volume}mL</td>
                  <td data-label="100mL당">{fmt(Math.round(unit(x)))}원</td>
                  <td>
                    <button
                      aria-label="행 삭제"
                      onClick={() => update(list.filter((_, j) => j !== i))}
                    >
                      <Trash2 />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="panel">
        <h2>조사 결과 추가</h2>
        <p>
          직접 확인한 가격과 출처를 기록하세요. 이 브라우저에서 선택한
          데이터별로 보관하며 외부 사이트에서 자동 수집하지 않습니다.
        </p>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const x = Object.fromEntries(new FormData(f).entries());
            update([
              ...list,
              {
                name: String(x.name),
                source: String(x.source),
                dt: String(x.dt),
                price: +x.price,
                shipping: +x.shipping,
                volume: +x.volume,
              },
            ]);
            f.reset();
          }}
        >
          {[
            "상품명",
            "판매가(원)",
            "배송비(원)",
            "용량(mL)",
            "출처",
            "관측일",
          ].map((v, i) => (
            <label key={i}>
              <small>{v}</small>
              <br />
              <input
                style={{ width: 145 }}
                name={
                  ["name", "price", "shipping", "volume", "source", "dt"][i]
                }
                type={i === 5 ? "date" : i >= 1 && i <= 3 ? "number" : "text"}
                min={i === 2 ? 0 : 1}
                maxLength={140}
                required
              />
            </label>
          ))}
          <button className="primary">
            <Plus />
            추가
          </button>
        </form>
      </div>
    </>
  );
}
