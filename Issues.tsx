import { browserStorage } from "./storage";
import React, { useMemo, useState, useRef } from "react";
import {
  ArrowRight,
  Bookmark,
  Check,
  ChevronRight,
  Copy,
  FilePenLine,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import {
  type Draft,
  type Review,
  type Store,
  fmt,
  pct,
  rate,
  pending,
  groupIssues,
  excerpts,
  offset,
} from "./analytics";
import { Product } from "./Product";
type Props = {
  store: Store;
  now: Review[];
  before: Review[];
  start: string;
  last: string;
  days: number;
  open: (r: Review) => void;
  show: (filter: string, product?: string, label?: string) => void;
  create: (r: Review) => void;
  edit: (d: Draft) => void;
  report: () => void;
  writable: boolean;
  busy: boolean;
};
type Issue = ReturnType<typeof groupIssues>[number];
const short = (date: string) => date.slice(5).replace("-", "/");
const change = (n: number | null) =>
  n === null ? "비교 불가" : (n > 0 ? "+" : "") + n.toFixed(1) + "%p";
const priority = (r: Review) => r.danger && pending(r);
function Periods({
  issue,
  start,
  last,
  days,
}: {
  issue: Issue;
  start: string;
  last: string;
  days: number;
}) {
  const counts = new Map<string, number>();
  for (const r of issue.rows) counts.set(r.dt, (counts.get(r.dt) ?? 0) + 1);
  const dates = Array.from({ length: days }, (_, i) => offset(start, i));
  const high = Math.max(1, ...counts.values());
  return (
    <div className="trend">
      <div>
        <div className="measure">
          <strong>{pct(issue.share)}</strong>
          <span
            className={
              issue.delta === null ? "" : issue.delta > 0 ? "rise" : "fall"
            }
          >
            {change(issue.delta)}
          </span>
        </div>
        <div>
          상품 리뷰 {fmt(issue.total)}건 중 <b>{issue.rows.length}건</b>
        </div>
        <small>
          {issue.previous
            ? `직전 ${days}일　${issue.prev}/${issue.previous}건 · ${pct(rate(issue.prev, issue.previous))}`
            : "직전 기간에 등록된 상품 리뷰 없음"}
        </small>
      </div>
      <div className="daily" aria-label="기간 내 일별 이슈 건수">
        <div className="ticks">
          {dates.map((d) => {
            const n = counts.get(d) ?? 0;
            return (
              <div key={d} title={short(d) + " · " + n + "건"}>
                <span style={{ height: (n / high) * 68 + "%" }}>
                  {(days < 15 || n === high) && <small>{n}</small>}
                </span>
              </div>
            );
          })}
        </div>
        <div className="tickLabels">
          <span>{short(start)}</span>일별 건수<span>{short(last)}</span>
        </div>
      </div>
    </div>
  );
}
function readPins(key: string): string[] {
  try {
    const data = JSON.parse(browserStorage().getItem(key) ?? "[]");
    return Array.isArray(data) ? data.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}
export function Issues({
  store,
  now,
  before,
  start,
  last,
  days,
  open,
  show,
  create,
  edit,
  report,
  writable,
  busy,
}: Props) {
  const groups = useMemo(() => groupIssues(now, before), [now, before]);
  const sample = store.batch.id === 1;
  const storage =
    (document.documentElement.dataset.scope || "") +
    "nx.pins." +
    store.batch.id;
  const [pins, setPins] = useState(() => readPins(storage));
  const [filter, setFilter] = useState("전체");
  const [query, search] = useState("");
  const [key, select] = useState("");
  const [limit, more] = useState(30);
  const [message, say] = useState("");
  const [phoneDetail, expand] = useState(false);
  const focus = useRef<HTMLDivElement>(null);
  const listOffset = useRef(0);
  function backToList() {
    expand(false);
    requestAnimationFrame(() => {
      if (window.matchMedia("(max-width:790px)").matches)
        window.scrollTo(0, listOffset.current);
    });
  }
  const signals = now.filter(priority);
  const subset = groups.filter((g) =>
    filter === "관심"
      ? pins.includes(g.key)
      : filter === "증가"
        ? g.delta !== null && g.delta > 0
        : true,
  );
  const visible = subset.filter((g) =>
    (g.product + " " + g.label)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const issue = visible.find((g) => g.key === key) ?? visible[0];
  const ready = issue?.rows.find((r) => !pending(r));
  const example = issue
    ? excerpts(ready ? [ready, ...issue.rows] : issue.rows)
    : [];
  const draft =
    ready &&
    store.drafts.find(
      (d) =>
        d.review === ready.id && d.rev === ready.rev && d.kind === "개선 요청",
    );
  const starred = issue && pins.includes(issue.key);
  function reset() {
    select("");
    more(30);
    say("");
    expand(false);
    if (focus.current) focus.current.scrollTop = 0;
  }
  function pin() {
    const updated = starred
      ? pins.filter((k) => k !== issue.key)
      : [...pins, issue.key];
    try {
      browserStorage().setItem(storage, JSON.stringify(updated));
      setPins(updated);
      say("");
      if (filter === "관심") backToList();
    } catch {
      say("브라우저에 관심 목록을 저장하지 못했어요.");
    }
  }
  function summary() {
    return [
      issue.product + " · " + issue.label,
      start +
        " ~ " +
        last +
        " · 해당 상품 리뷰 " +
        issue.total +
        "건 중 " +
        issue.rows.length +
        "건 (" +
        pct(issue.share) +
        ")",
      issue.previous
        ? `직전 ${days}일 ${issue.prev}/${issue.previous}건 · ${change(issue.delta)}`
        : "직전 기간 비교 자료 없음",
      "원문 ID " + example.map((r) => r.rid).join(", "),
    ].join("\n");
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(summary());
      say("기간과 원문 ID를 복사했어요.");
    } catch {
      say("아래 내용을 선택해서 복사하세요.");
    }
  }
  return (
    <>
      <div className="overview">
        <button onClick={() => show("전체")}>
          전체 리뷰 <b>{fmt(now.length)}</b>
        </button>
        <button onClick={() => show("불만")}>
          불만 <b>{fmt(now.filter((r) => r.label !== "일반").length)}</b>
        </button>
        <button onClick={() => show("검토 대기")}>
          검토 대기 <b>{fmt(now.filter(pending).length)}</b>
        </button>
        <button onClick={report}>
          운영 보고서 <ArrowRight />
        </button>
      </div>
      {signals.length > 0 && (
        <button
          className="signal"
          onClick={() =>
            signals.length > 1 ? show("안전 신호") : open(signals[0])
          }
        >
          <ShieldAlert />
          <b>안전 신호 {signals.length}건</b>
          <span>
            {signals[0].product}　{signals[0].text}
          </span>
          <strong>
            {signals.length > 1 ? "목록 보기" : "원문 검토"} <ArrowRight />
          </strong>
        </button>
      )}
      <div className={"desk" + (phoneDetail && issue ? " detailMode" : "")}>
        <div className="indexPane">
          <div
            className="issueFilters"
            role="group"
            aria-label="상품과 불만 유형 조합"
          >
            {["전체", "증가", "관심"].map((mode) => (
              <button
                key={mode}
                title={
                  mode === "증가"
                    ? "직전 기간보다 비중이 늘어난 이슈"
                    : mode === "관심"
                      ? "책갈피로 저장한 이슈"
                      : "현재 기간의 전체 이슈"
                }
                aria-pressed={mode === filter}
                onClick={() => {
                  reset();
                  setFilter(mode);
                }}
              >
                {mode}{" "}
                <span>
                  {mode === "전체"
                    ? groups.length
                    : mode === "증가"
                      ? groups.filter((g) => g.delta !== null && g.delta > 0)
                          .length
                      : groups.filter((g) => pins.includes(g.key)).length}
                </span>
              </button>
            ))}
          </div>
          <div className="issueSearch">
            <Search />
            <input
              value={query}
              aria-label="상품 또는 이슈 검색"
              placeholder="상품명 또는 불만 유형 검색"
              onChange={(e) => {
                reset();
                search(e.target.value);
              }}
            />
            {query && (
              <button
                aria-label="검색 지우기"
                onClick={() => {
                  reset();
                  search("");
                }}
              >
                <X />
              </button>
            )}
          </div>
          <div className="listHead">
            상품 · 불만 유형<span>건수순 ↓</span>
          </div>
          <div ref={focus} className="issueList">
            {visible.slice(0, limit).map((g) => (
              <button
                key={g.key}
                aria-pressed={g.key === issue?.key}
                onClick={() => {
                  if (window.matchMedia("(max-width:790px)").matches) {
                    listOffset.current = window.scrollY;
                    requestAnimationFrame(() => window.scrollTo(0, 0));
                  }
                  select(g.key);
                  expand(true);
                  say("");
                }}
              >
                <Product name={g.product} sample={sample} />
                <span className="itemText">
                  <b>{g.product}</b>
                  <small>
                    {g.label}
                    {pins.includes(g.key) && <Bookmark fill="currentColor" />}
                  </small>
                </span>
                <span className="count">
                  {fmt(g.rows.length)}
                  <small>건</small>
                </span>
              </button>
            ))}
            {visible.length > limit && (
              <button onClick={() => more(limit + 30)}>30개 더 보기</button>
            )}
            {!issue && (
              <p>
                {query
                  ? "검색 결과가 없습니다."
                  : filter === "관심"
                    ? "상품 이슈의 책갈피를 눌러 관심 목록에 추가하세요."
                    : filter === "증가"
                      ? "직전 기간과 비교해 비중이 증가한 이슈가 없습니다."
                      : "해당 기간에 불만으로 분류된 리뷰가 없습니다."}
              </p>
            )}
          </div>
        </div>
        {issue ? (
          <div className="evidence" key={issue.key}>
            <button className="backToList" onClick={backToList}>
              ← 이슈 목록
            </button>
            <div className="evidenceHead">
              <div>
                <span>{issue.product}</span>
                <h2>{issue.label}</h2>
              </div>
              <button
                aria-label={starred ? "관심 해제" : "관심 등록"}
                title={starred ? "관심 해제" : "관심 등록"}
                aria-pressed={starred}
                onClick={pin}
              >
                <Bookmark fill={starred ? "currentColor" : "none"} />
              </button>
            </div>
            <Periods {...{ issue, start, last, days }} />
            {issue.total < 10 && (
              <small>상품 리뷰가 10건 미만이라 비율 변화가 클 수 있어요.</small>
            )}
            <div className="evidenceLabel">
              <b>고객 원문</b>
              <button onClick={() => show("불만", issue.product, issue.label)}>
                전체 {fmt(issue.rows.length)}건 <ArrowRight />
              </button>
            </div>
            {example.map((r) => (
              <button className="quote" key={r.id} onClick={() => open(r)}>
                <span>
                  <small>
                    {r.rid}　{short(r.dt)}　
                    <span className="rating">★ {r.stars}</span>
                    {pending(r) ? "　검토 대기" : r.rev ? "　검토 완료" : ""}
                  </small>
                  <span>{r.text}</span>
                </span>
                <ChevronRight />
              </button>
            ))}
            <div className="deskActions">
              <button onClick={copy}>
                {message.includes("복사했") ? <Check /> : <Copy />}근거 복사
              </button>
              {draft ? (
                <button className="primary" onClick={() => edit(draft)}>
                  <FilePenLine />
                  {draft.approved ? "승인본 보기" : "개선 요청 열기"}
                </button>
              ) : (
                writable && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      ready ? create(ready) : open(issue.rows[0])
                    }
                  >
                    <FilePenLine />
                    {ready ? "개선 요청 작성" : "원문 먼저 검토"}
                  </button>
                )
              )}
            </div>
            <small role="status">
              {message ||
                (ready && (writable || draft)
                  ? (draft ? "연결된 원문 " : "개선 요청 기준 원문 ") +
                    ready.rid
                  : "")}
            </small>
            {message.includes("선택해서") && (
              <textarea
                readOnly
                rows={4}
                value={summary()}
                onFocus={(e) => e.target.select()}
              />
            )}
          </div>
        ) : (
          <div className="deskEmpty">
            목록에서 확인할 상품 이슈를 선택하세요.
          </div>
        )}
      </div>
    </>
  );
}
