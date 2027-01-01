import { browserStorage } from "./storage";
import React, { useState, useEffect } from "react";
import {
  GripVertical,
  ArrowDown,
  ArrowUp,
  Save,
  Trash2,
  RefreshCcw,
  ExternalLink,
  Workflow,
  ShieldCheck,
  ChevronRight,
  Plus,
  LockKeyhole,
} from "lucide-react";
import { fmt, pct, rate } from "./analytics";

export async function api(path: string, body?: unknown, signal?: AbortSignal) {
  const res = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          signal,
          method: "POST",
          headers: {
            "X-Nexus": "1",
            "Content-Type":
              body instanceof File
                ? "application/octet-stream"
                : "application/json",
          },
          body: body instanceof File ? body : JSON.stringify(body),
        },
  );
  if (!res.ok) {
    if (res.status === 401 && path !== "login") location.reload();
    const data = await res.json().catch(() => ({}));
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "입력값 또는 서버 연결을 확인하세요.",
    );
  }
  return res.json();
}
export type Identity = {
  user: string;
  role: "admin" | "editor" | "viewer";
  team: boolean;
  demo?: boolean;
};
export function Login({
  children,
}: {
  children: (identity: Identity) => React.ReactNode;
}) {
  const [user, set] = useState<Identity>(),
    [error, msg] = useState("");
  useEffect(() => {
    api("session")
      .then(set)
      .catch((e) => msg(e.message));
  }, []);
  if (user?.user) {
    document.documentElement.dataset.demo = user.demo ? "true" : "false";
    document.documentElement.dataset.scope = user.team ? user.user + "." : "";
    return children(user);
  }
  return (
    <div className="loading">
      <form
        className="panel"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api(
              "login",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
            location.reload();
          } catch (err) {
            msg((err as Error).message);
          }
        }}
      >
        <h2>
          <LockKeyhole /> NEXUS 팀 로그인
        </h2>
        {user && (
          <>
            <p>
              <input
                name="name"
                required
                autoComplete="username"
                placeholder="계정"
              />
            </p>
            <p>
              <input
                name="password"
                required
                type="password"
                autoComplete="current-password"
                placeholder="비밀번호"
              />
            </p>
            <button className="primary">로그인</button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </form>
    </div>
  );
}
type Job = {
  product: string;
  total: number;
  n: number;
  label: string;
  hits: number;
  review: number | null;
  rid: string;
};
type Preview = { expected: string; items: Job[] };
type Flow = { percent: number; count: number; steps: string[] };
type Run = {
  id: number;
  actor: string;
  config: string;
  created: number;
  skipped: number;
  at: string;
};
const actions = ["개선 요청", "CS 답변", "광고 문구"];
export function Builder({
  batch,
  days,
  show,
  done,
  viewer,
}: {
  batch: number;
  days: number;
  show: (p: string, l: string) => void;
  done: () => Promise<unknown>;
  viewer: boolean;
}) {
  const key = document.documentElement.dataset.scope + "nexus.plan." + batch;
  const [flow, set] = useState<Flow>(
    () =>
      JSON.parse(browserStorage().getItem(key) || "null") || {
        percent: 20,
        count: 5,
        steps: [actions[0]],
      },
  );
  const [view, preview] = useState<Preview>(),
    [runs, list] = useState<Run[]>([]),
    [message, msg] = useState(""),
    [busy, wait] = useState(false);
  const refresh = () => api("history/" + batch).then(list);
  useEffect(() => {
    refresh().catch((e) => msg(e.message));
  }, [batch]);
  function change(p: Partial<Flow>) {
    set({ ...flow, ...p });
    preview(undefined);
    msg("");
  }
  function move(label: string, index: number) {
    const next = flow.steps.filter((x) => x !== label);
    next.splice(index, 0, label);
    change({ steps: next });
  }
  async function submit(commit: boolean) {
    wait(true);
    msg("");
    try {
      if (commit && view) {
        const r = await api("execute/" + batch, {
          ...flow,
          days,
          expected: view.expected,
        });
        preview(undefined);
        await refresh();
        await done();
        msg(
          "초안 " +
            r.created +
            "건 생성 · 중복 또는 검토 대기 " +
            r.skipped +
            "건 제외. 초안 및 승인에서 확인하세요.",
        );
      } else preview(await api("preview/" + batch, { ...flow, days }));
    } catch (err) {
      preview(undefined);
      msg((err as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="panel">
        <h2>
          <Workflow />
          반복 불만 감지 <span className="spacer" />
          <button
            onClick={() => {
              browserStorage().setItem(key, JSON.stringify(flow));
              msg("이 브라우저에 조건과 작업 순서를 저장했어요.");
            }}
          >
            <Save />
            설정 저장
          </button>
        </h2>
        <div className="flowGrid">
          <div>
            <h3>01　상품 필터</h3>
            <p>최근 {days}일간 두 조건을 모두 충족한 상품</p>
            <div className="filters row">
              불만 비율{" "}
              <input
                aria-label="최소 비율"
                type="number"
                value={flow.percent}
                onChange={(e) =>
                  change({
                    percent: Math.max(
                      0,
                      Math.min(100, Math.floor(+e.target.value)),
                    ),
                  })
                }
              />
              % 이상
            </div>
            <div className="filters row">
              불만 건수{" "}
              <input
                aria-label="최소 건수"
                type="number"
                value={flow.count}
                onChange={(e) =>
                  change({
                    count: Math.max(
                      1,
                      Math.min(5000, Math.floor(+e.target.value)),
                    ),
                  })
                }
              />
              건 이상
            </div>
          </div>
          <div>
            <h3>02　작업 순서</h3>
            <p>작업을 추가하고 끌어서 순서를 바꾸세요.</p>
            {flow.steps.map((a, i) => (
              <div
                className="step"
                key={a}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", a)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const label = e.dataTransfer.getData("text/plain");
                  if (flow.steps.includes(label)) move(label, i);
                }}
              >
                <GripVertical />
                {i + 1}. {a}
                <span className="spacer" />
                <button
                  aria-label="위로"
                  disabled={!i}
                  onClick={() => move(a, i - 1)}
                >
                  <ArrowUp />
                </button>
                <button
                  aria-label="아래로"
                  disabled={i === flow.steps.length - 1}
                  onClick={() => move(a, i + 1)}
                >
                  <ArrowDown />
                </button>
                <button
                  aria-label="제거"
                  disabled={flow.steps.length === 1}
                  onClick={() =>
                    change({ steps: flow.steps.filter((x) => x !== a) })
                  }
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <div className="row">
              {actions
                .filter((a) => !flow.steps.includes(a))
                .map((a) => (
                  <button key={a} onClick={() => move(a, flow.steps.length)}>
                    <Plus />
                    {a}
                  </button>
                ))}
            </div>
          </div>
          <div>
            <h3>03　사람의 승인</h3>
            <p>
              최다 불만 유형의 대표 리뷰로 템플릿 초안을 작성합니다. 검토 대기
              원문은 제외하고 외부로 발송하지 않습니다.
            </p>
            <em>
              <ShieldCheck />
              승인 대기함으로 이동
            </em>
          </div>
        </div>
        <div className="row">
          <button
            className="primary"
            disabled={busy || viewer}
            onClick={() => submit(false)}
          >
            대상 미리보기 <ChevronRight />
          </button>
          <small>
            {viewer
              ? "편집자 권한이 필요합니다."
              : "같은 원문과 검토 버전의 기존 초안은 건너뜁니다."}
          </small>
        </div>
        {message && <article role="status">{message}</article>}
      </div>
      {view && (
        <div className="panel">
          <h2>
            대상 상품 {view.items.length}개<span className="spacer" />
            <button
              className="primary"
              disabled={busy || !view.items.length || view.items.length > 100}
              onClick={() => submit(true)}
            >
              일괄 초안 생성
            </button>
          </h2>
          {view.items.length > 100 && (
            <p>조건을 좁혀 100개 이하로 조정하세요.</p>
          )}
          {view.items.map((x) => (
            <article key={x.product}>
              <div className="row">
                <b>{x.product}</b> {x.n} / {x.total}건 ·{" "}
                {pct(rate(x.n, x.total))} <span className="spacer" />
                <button onClick={() => show(x.product, x.label)}>
                  근거 확인
                </button>
              </div>
              {x.label} {x.hits}건 ·{" "}
              {x.review ? "대표 원문 " + x.rid : "먼저 검토를 완료하세요."}
            </article>
          ))}
        </div>
      )}
      <div className="panel">
        <h2>최근 실행 이력</h2>
        {!runs.length && <small>아직 실행한 작업이 없습니다.</small>}
        {runs.map((r) => {
          const cfg = JSON.parse(r.config);
          return (
            <article key={r.id}>
              <b>{cfg.steps.join(" → ")}</b>　생성 {r.created} · 제외{" "}
              {r.skipped}
              <p>
                {cfg.days}일 / {cfg.percent}% 이상 / {cfg.count}건 이상　·　
                {r.actor}　{r.at} UTC
              </p>
            </article>
          );
        })}
      </div>
    </>
  );
}
type Price = {
  price: number;
  unit: number;
  type: string;
  since: string;
  until: string;
};
type Snapshot = {
  at: string;
  items: { title: string; url: string; ml: number; prices: Price[] }[];
  errors: { url: string; error: string }[];
};
export function Monitor({ admin }: { admin: boolean }) {
  const [records, set] = useState<Snapshot[]>([]),
    [pending, wait] = useState(false),
    [message, msg] = useState(""),
    [idx, index] = useState(0);
  useEffect(() => {
    api("market")
      .then(set)
      .catch((e) => msg(e.message));
  }, []);
  const data = records[idx];
  function difference(url: string, price: Price) {
    const prev = records[idx + 1]?.items
      .find((x) => x.url === url)
      ?.prices.find((y) => y.type === price.type);
    if (!prev) return "—";
    const diff = price.price - prev.price;
    return (diff > 0 ? "+" : "") + fmt(diff) + "원";
  }

  return (
    <div className="panel">
      <h2>
        국내 판매가 관측 <span className="spacer" />
        <button
          disabled={pending || !admin}
          onClick={async () => {
            wait(true);
            msg("");
            try {
              await api("market", {});
              set(await api("market"));
              index(0);
            } catch (e) {
              msg((e as Error).message);
            } finally {
              wait(false);
            }
          }}
        >
          <RefreshCcw />
          {pending ? "조회 중" : "지금 조회"}
        </button>
      </h2>
      <p>
        IKEA 코리아 추적 상품 · 배송비 제외 · 조회 시점에 공개된 가격입니다.
        아래 수동 비교표와 별도로 관리합니다.
      </p>
      {message && <article>{message}</article>}
      {data && (
        <>
          <label>
            조회 기록　
            <select value={idx} onChange={(e) => index(+e.target.value)}>
              {records.map((r, i) => (
                <option key={r.at} value={i}>
                  {new Date(r.at).toLocaleString("ko-KR")}
                  {i === records.length - 1 ? " · 초기 수집본" : ""}
                </option>
              ))}
            </select>
          </label>
          <div className="phoneOffers">
            {data.items.map((item) => (
              <div className="offerCard" key={item.url}>
                <a
                  className="source"
                  target="_blank"
                  rel="noreferrer"
                  href={item.url}
                >
                  {item.title} <ExternalLink />
                </a>
                <div className="offerHead">
                  <b>{item.ml}mL</b>
                  <span>표시가</span>
                  <span>100mL당</span>
                </div>
                {item.prices.map((p) => (
                  <div className="offerRow" key={p.type}>
                    <div className="offerValues">
                      <em>{p.type}</em>
                      <strong>{fmt(p.price)}원</strong>
                      <span>{fmt(p.unit)}원</span>
                    </div>
                    <small>
                      직전 대비 {difference(item.url, p)} ·{" "}
                      {p.until ? p.since + " ~ " + p.until : "기간 표기 없음"}
                    </small>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="scroll desktopOffers">
            <table>
              <thead>
                <tr>
                  {[
                    "출처 및 용량",
                    "가격 구분",
                    "표시가",
                    "100mL당",
                    "직전 대비",
                    "적용 기간",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.flatMap((x) =>
                  x.prices.map((p) => {
                    return (
                      <tr key={x.url + p.type}>
                        <td>
                          <a
                            className="source"
                            target="_blank"
                            rel="noreferrer"
                            href={x.url}
                          >
                            {x.title} <ExternalLink />
                          </a>
                          <small>　{x.ml}mL</small>
                        </td>
                        <td>
                          <em>{p.type}</em>
                        </td>
                        <td>{fmt(p.price)}원</td>
                        <td>{fmt(p.unit)}원</td>
                        <td>{difference(x.url, p)}</td>
                        <td>
                          {p.until
                            ? p.since + " ~ " + p.until
                            : "별도 표기 없음"}
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
          {data.errors.map((e) => (
            <p key={e.url}>
              수집 실패 · {e.url} · {e.error}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
export function Audit() {
  const [events, set] = useState<
    { id: number; at: string; actor: string; route: string; status: number }[]
  >([]);
  useEffect(() => {
    api("audit")
      .then(set)
      .catch(() => set([]));
  }, []);
  return (
    <div className="panel">
      <h2>
        작업 감사 기록 <small>최근 60건 · UTC</small>
      </h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>시각</th>
              <th>담당자</th>
              <th>요청</th>
              <th>상태</th>
            </tr>
          </thead>
          <tbody>
            {events.map((x) => (
              <tr key={x.id}>
                <td>{x.at}</td>
                <td>{x.actor}</td>
                <td>{x.route}</td>
                <td>{x.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
