import { Login, Identity, api, Monitor, Builder, Audit } from "./extensions";
import React, { useState as state, useEffect, useMemo } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  MessagesSquare,
  Workflow,
  FlaskConical,
  Files,
  Database,
  ArrowUpRight,
  ArrowDownRight,
  Upload,
  ChevronRight,
  CalendarDays,
  Search,
  X,
  Inbox,
  TriangleAlert,
  Star,
  ArrowRight,
  Check,
  Printer,
  FileDown,
  Menu,
  ShieldCheck,
  RefreshCcw,
  ShoppingBag,
  ClipboardList,
  ChartNoAxesCombined,
  Sparkles,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  Store,
  Review,
  Draft,
  analyze,
  bad,
  pending,
  pct,
  rate,
  fmt,
} from "./analytics";
import "./style.css";
import "./desk.css";
import { Issues } from "./Issues";
import { Trial, Market } from "./modules";

import { Performance, Research } from "./Commerce";
import { Workspace } from "./Workspace";
const pages = [
  "상품 이슈",
  "리뷰 검토함",
  "업무 자동화",
  "초안 및 승인",
  "AI 실험실",
  "데이터 관리",
  "운영 보고서",
  "시장 조사",
  "판매 실적",
];
const icons = [
  LayoutDashboard,
  MessagesSquare,
  Workflow,
  Files,
  FlaskConical,
  Database,
  ClipboardList,
  ChartNoAxesCombined,
  ShoppingBag,
];
const colors = [
  "#0b997d",
  "#5578dc",
  "#f4a753",
  "#ac83db",
  "#e57676",
  "#acbacb",
];
function Delta({
  n,
  unit = "건",
  invert = false,
}: {
  n: number | null;
  unit?: string;
  invert?: boolean;
}) {
  if (n === null) return <small>비교 자료 없음</small>;
  const Icon = n > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={
        "delta " + (n === 0 ? "gray" : n > 0 !== invert ? "green" : "red")
      }
    >
      {n !== 0 && <Icon size={14} />}
      {Number(Math.abs(n).toFixed(1))}
      {unit}
    </span>
  );
}
type AdCheck = {
  issues: string[];
  options: string[];
  facts: string[];
  unresolved: string[];
  product: string;
};
function AdChecker({
  id,
  text,
  write,
}: {
  id: number;
  text: string;
  write: (s: string) => void;
}) {
  const [result, show] = state<AdCheck>();
  const [error, fail] = state(false);
  useEffect(() => {
    let current = true;
    show(undefined);
    fail(false);
    if (!text.trim()) return;
    const t = setTimeout(
      () =>
        api("check-copy/" + id, { body: text })
          .then((r) => {
            if (current) show(r);
          })
          .catch(() => {
            if (current) fail(true);
          }),
      300,
    );
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [text, id]);
  if (!text.trim()) return <p>문구를 입력하세요.</p>;
  if (!result)
    return (
      <p>
        {error ? "검사 연결 오류 · 승인 시 다시 검사합니다." : "문구 대조 중…"}
      </p>
    );
  return (
    <article className="adcheck">
      <b>광고 문구 대조</b>
      <p>상품명 근거　{result.product}</p>
      {result.issues.length ? (
        <div role="alert">
          {result.issues.map((x, i) => (
            <p className="red" key={i}>
              {x}
            </p>
          ))}
          {result.unresolved.join(", ")}
        </div>
      ) : (
        <em className="green">규칙 검사 통과 · 담당자 확인 필요</em>
      )}
      <p>문구 바꾸기</p>
      {result.options.map((x, i) => (
        <button
          key={x}
          style={{ textAlign: "left", fontSize: 13, marginBottom: 5 }}
          onClick={() => write(x)}
        >
          {i === 0 ? "A" : "B"}　{x}
        </button>
      ))}
      <small style={{ display: "block" }}>
        상품명에 적힌 용량·중량을 환산해 대조합니다. 소재나 품질은 별도로
        확인하세요.
      </small>
    </article>
  );
}
function App({ identity }: { identity: Identity }) {
  const admin = identity.role === "admin";
  const [saleFilter, setSaleFilter] = state({ product: "", days: 7 });
  const [requested, requestSales] = state<{ product: string; days: number }>();
  function salesPage(product = "", days = 7) {
    navigate(8);
    setSaleFilter({ product, days: [7, 14, 30].includes(days) ? days : 7 });
  }

  const [cloud, setCloud] = state(false);
  const [s, set] = state<Store>(),
    [page, go] = state(-1),
    [days, setDays] = state(7),
    [menu, toggle] = state(false);
  const [filter, filt] = state("검토 대기"),
    [label, choose] = state(""),
    [product, select] = state(""),
    [q, search] = state(""),
    [limit, more] = state(30);
  const [id, pick] = state(0),
    [did, edit] = state(0),
    [note, reason] = state(""),
    [choice, change] = state(""),
    [body, write] = state(""),
    [hint, suggest] = state(""),
    [llm, enable] = state(false);
  const [busy, wait] = state(""),
    [toast, msg] = state(""),
    [lab, report] = state<any>();
  const [allTime, all] = state(false);
  const calc = useMemo(() => (s ? analyze(s, days) : null), [s, days]);
  function close() {
    pick(0);
    edit(0);
  }
  function navigate(i: number) {
    if (i === 8) setSaleFilter({ product: "", days: 7 });
    go(i);
    toggle(false);
    close();
    window.scrollTo(0, 0);
  }
  async function load(batch = s?.batch.id || 1) {
    const data: Store = await api("state?batch=" + batch);
    set(data);
    return data;
  }
  async function action(message: string, fn: () => Promise<unknown>) {
    if (busy) return;
    wait(message);
    msg("");
    try {
      await fn();
    } catch (e) {
      msg((e as Error).message);
    } finally {
      wait("");
    }
  }
  useEffect(() => {
    load().catch((e) => msg(e.message));
    api("lab")
      .then(report)
      .catch((e) => msg(e.message));
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => msg(""), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        toggle(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  if (!s || !calc)
    return <div className="loading">{toast || "NEXUS · 데이터 준비 중"}</div>;
  const { now, before, start, last, daily, ranked, issues } = calc;
  const current = now.filter(pending),
    negative = now.filter(bad),
    queue = s.drafts.filter((d) => !d.approved && d.rev === d.current);
  const r = s.reviews.find((r) => r.id === id),
    draft = s.drafts.find((d) => d.id === did);
  const pool = allTime ? s.reviews : now;
  const shown = pool.filter(
    (r) =>
      (!label || label === r.label) &&
      (!product || product === r.product) &&
      (!q ||
        (r.text + r.rid + r.product).toLowerCase().includes(q.toLowerCase())) &&
      (filter === "전체" ||
        (filter === "검토 대기" && pending(r)) ||
        (filter === "검토 완료" && r.rev) ||
        (filter === "안전 신호" && r.danger) ||
        (filter === "불만" && bad(r))),
  );
  function reviews(f = "전체", p = "", l = "", full = false) {
    filt(f);
    select(p);
    choose(l);
    all(full);
    search("");
    more(30);
    navigate(1);
  }
  function open(x: Review) {
    edit(0);
    pick(x.id);
    change(x.label);
    reason("");
    suggest("");
    enable(false);
    setCloud(false);
  }
  function editor(d: Draft) {
    pick(0);
    edit(d.id);
    write(d.body);
  }
  async function switchTo(n: number) {
    await load(n);

    reviews("전체", "", "", true);
    navigate(5);
  }
  function gen(x: Review, kind: string, templateOnly = false) {
    action("초안 작성 중", async () => {
      if (
        !templateOnly &&
        cloud &&
        !confirm(
          "상품명과 분류를 Anthropic에 보내 유료 API로 초안을 생성합니다. 진행할까요?",
        )
      )
        return;
      const key = await api("draft/" + x.id, {
        kind,
        llm: !templateOnly && llm,
        cloud: !templateOnly && cloud,
      });
      const data = await load();
      navigate(3);
      editor(data.drafts.find((d) => d.id === key)!);
    });
  }
  const avg = (a: Review[]) =>
    a.reduce((n, r) => n + r.stars, 0) / (a.length || 1);
  const metrics = [
    {
      name: "전체 리뷰",
      value: fmt(now.length),
      diff: now.length - before.length,
      k: "전체",
      icon: MessagesSquare,
      color: colors[0],
      f: "전체",
    },
    {
      name: "불만 비율",
      value: pct(rate(negative.length, now.length)),
      diff:
        rate(negative.length, now.length) -
        rate(before.filter(bad).length, before.length),
      unit: "%p",
      k: "불만",
      icon: TriangleAlert,
      color: "#ed805b",
      f: "불만",
    },
    {
      name: "평균 별점",
      value: avg(now).toFixed(2),
      diff: avg(now) - avg(before),
      unit: "점",
      k: "평점",
      icon: Star,
      color: "#ebaa33",
      f: "전체",
    },
    {
      name: "검토 대기",
      value: fmt(current.length),
      diff: current.length - before.filter(pending).length,
      k: "검토",
      icon: Inbox,
      color: "#7771dd",
      f: "검토 대기",
    },
  ];

  const period = (
    <select
      aria-label="분석 기간"
      value={days}
      onChange={(e) => {
        setDays(+e.target.value);

        all(false);
        select("");
      }}
    >
      {[7, 14, 30].map((d) => (
        <option key={d} value={d}>
          최근 {d}일
        </option>
      ))}
    </select>
  );
  const upload = (
    <label className="primary button">
      <Upload />
      리뷰 업로드
      <input
        type="file"
        hidden
        accept=".csv,.xlsx"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file)
            action("데이터 분석 중", async () => {
              if (file.size > 5e6) throw Error("5MB 이하 파일을 선택하세요.");
              await switchTo(
                await api("import?name=" + encodeURIComponent(file.name), file),
              );
              msg("새 데이터로 분류를 완료했어요.");
            });
        }}
      />
    </label>
  );
  const table = (items: typeof ranked) => (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {[
              "상품명",
              "리뷰 수",
              "불만 건수",
              "불만 비율",
              "직전 대비",
              "주요 이슈",
              "",
            ].map((t) => (
              <th key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((x) => (
            <tr
              key={x.product}
              onClick={() => reviews(x.n ? "불만" : "전체", x.product)}
            >
              <td>
                <button className="plain">
                  <ShoppingBag />
                  {x.product}
                </button>
                {x.urgent && <em className="red">안전</em>}
              </td>
              <td>{fmt(x.total)}</td>
              <td>{x.n}</td>
              <td>
                <b>{pct(x.val)}</b>
                {x.total < 10 && <small> 소표본</small>}
              </td>
              <td>
                <Delta n={x.delta} unit="%p" invert />
              </td>
              <td>
                {x.n ? (
                  <em>
                    {x.top.label} · {x.top.value}
                  </em>
                ) : (
                  "—"
                )}
              </td>
              <td>
                <ChevronRight />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="app">
      <div hidden={page !== -1}>
        <Workspace
          key={s.batch.id}
          active={page === -1}
          salesPage={salesPage}
          requested={requested}
          consumed={() => requestSales(undefined)}
          s={s}
          identity={identity}
          open={open}
          navigate={navigate}
          pages={pages}
          load={load}
          msg={msg}
        />
      </div>
      {page !== -1 && (
        <>
          {menu && <div className="shade" onClick={() => toggle(false)} />}
          <aside className={menu ? "open" : ""}>
            <div className="logo">
              <svg viewBox="0 0 32 32" width="27" aria-hidden="true">
                <path
                  d="M2 4h8l12 15V4h8v24h-8L10 13v15H2z"
                  fill="currentColor"
                />
              </svg>
              NEXUS
            </div>
            {pages.map((name, i) => {
              const I = icons[i];
              return (
                <React.Fragment key={i}>
                  {(i === 0 || i === 4) && (
                    <h6>{i ? "분석 및 관리" : "업무 공간"}</h6>
                  )}
                  <button
                    className={page === i ? "active" : ""}
                    onClick={() =>
                      i === 1 ? reviews("검토 대기") : navigate(i)
                    }
                  >
                    <I />
                    {name}
                    {(i === 1 || i === 3) && (
                      <sup>{i === 1 ? current.length : queue.length}</sup>
                    )}
                  </button>
                </React.Fragment>
              );
            })}
            <div className="sidefoot">
              <div className="avatar">
                {identity.team ? identity.user[0].toUpperCase() : "OP"}
              </div>
              <div>
                {identity.team ? identity.user : "운영 담당자"}
                <small>
                  {
                    { admin: "관리자", editor: "편집자", viewer: "조회자" }[
                      identity.role
                    ]
                  }
                </small>
                {identity.team && (
                  <button
                    className="plain"
                    onClick={async () => {
                      await api("logout", {});
                      location.reload();
                    }}
                  >
                    로그아웃
                  </button>
                )}
              </div>
            </div>
          </aside>
          <main>
            <header>
              <button
                aria-label="메뉴 열기"
                className="mobile"
                onClick={() => toggle(true)}
              >
                <Menu />
              </button>
              <button className="nxBack" onClick={() => navigate(-1)}>
                <MessagesSquare />
                대화로 돌아가기
              </button>
              <ChevronRight />
              {pages[page]}
              <div className="spacer" />
              <span className="live">
                <i />{" "}
                {identity.demo
                  ? "체험판 · 가상 데이터"
                  : identity.team
                    ? "팀 모드"
                    : "로컬 실행 중"}
              </span>
              <select
                aria-label="데이터 선택"
                value={s.batch.id}
                onChange={(e) =>
                  action("전환 중", () => switchTo(+e.target.value))
                }
              >
                {s.batches.map((b) => (
                  <option value={b.id} key={b.id}>
                    {b.id} · {b.name}
                  </option>
                ))}
              </select>
            </header>
            <section className={page === 0 ? "workArea" : ""}>
              <div className="heading">
                <div>
                  <h1>{pages[page]}</h1>
                  {page !== 0 && (
                    <p>
                      {
                        [
                          "",
                          "분류 결과와 고객 원문을 대조하고 담당자의 판단을 기록하세요.",
                          "조건에 맞는 상품을 찾고 담당자에게 전달할 요청서를 만드세요.",
                          "근거와 문구를 확인한 뒤 승인본만 내보낼 수 있어요.",
                          "같은 예시에서 분류 방법별 오류와 검토 부담을 비교하세요.",
                          "데이터를 추가해도 기존 검토 내역은 유지됩니다.",
                          "분석 결과와 검토 이력을 공유하세요.",
                          "출처가 있는 관측값을 같은 단위로 비교하세요.",
                          "상품별 매출과 광고비, 반품률을 리뷰와 같은 기간으로 비교합니다.",
                        ][page]
                      }
                    </p>
                  )}
                </div>
                <div className="row">
                  {[0, 1, 2, 6].includes(page) && (
                    <div className="dates">
                      <CalendarDays />
                      {allTime && page === 1
                        ? "전체 기간"
                        : start.slice(5).replace("-", ".") +
                          " – " +
                          last.slice(5).replace("-", ".")}
                      {period}
                    </div>
                  )}
                  {(page === 0 || page === 5) && admin && upload}
                  {page === 6 && (
                    <button className="primary" onClick={() => window.print()}>
                      <Printer />
                      인쇄 / PDF
                    </button>
                  )}
                </div>
              </div>
              {page === 0 && (
                <Issues
                  key={s.batch.id + "-" + days}
                  store={s}
                  now={now}
                  before={before}
                  start={start}
                  last={last}
                  days={days}
                  open={open}
                  show={reviews}
                  create={(review) => gen(review, "개선 요청", true)}
                  edit={editor}
                  report={() => navigate(6)}
                  writable={identity.role !== "viewer"}
                  busy={!!busy}
                />
              )}
              {page === 6 && (
                <>
                  <h3>
                    {s.batch.name} · {start} ~ {last}
                  </h3>
                  <div className="kpis">
                    {metrics.map((m, i) => (
                      <button
                        key={m.name}
                        className="panel metric"
                        onClick={() => reviews(m.f)}
                      >
                        <span>
                          <m.icon style={{ color: m.color }} />
                          {m.name}
                        </span>
                        <strong>{m.value}</strong>
                        <div>
                          <Delta
                            n={before.length ? m.diff : null}
                            unit={m.unit}
                            invert={i === 1 || i === 3}
                          />{" "}
                          {before.length > 0 && (
                            <small>직전 {days}일 대비</small>
                          )}
                        </div>
                        <div className="spark">
                          <ResponsiveContainer>
                            <AreaChart data={daily}>
                              <defs>
                                <linearGradient
                                  id={"g" + i}
                                  x1="0"
                                  x2="0"
                                  y1="0"
                                  y2="1"
                                >
                                  <stop stopColor={m.color} stopOpacity=".26" />
                                  <stop
                                    offset="1"
                                    stopColor={m.color}
                                    stopOpacity="0"
                                  />
                                </linearGradient>
                              </defs>
                              <YAxis hide domain={["dataMin", "dataMax"]} />
                              <Area
                                type="monotone"
                                dataKey={m.k}
                                strokeWidth={2}
                                stroke={m.color}
                                fill={"url(#g" + i + ")"}
                                isAnimationActive={false}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      </button>
                    ))}
                  </div>
                  {current.some((x) => x.danger) && (
                    <button
                      className="alert"
                      onClick={() => reviews("안전 신호")}
                    >
                      <ShieldCheck />
                      <b>
                        안전 신호 {current.filter((x) => x.danger).length}건
                      </b>
                      <span>{current.find((x) => x.danger)?.text}</span>
                      <strong>
                        우선 검토 <ArrowRight />
                      </strong>
                    </button>
                  )}
                  <div className="charts">
                    <div className="panel">
                      <h2>
                        리뷰 추이 <span className="spacer" />
                        <small>
                          <i />
                          전체 리뷰　
                          <i style={{ background: "#f48661" }} />
                          불만 리뷰
                        </small>
                      </h2>
                      <ResponsiveContainer width="100%" height={220}>
                        <AreaChart
                          data={daily}
                          margin={{ top: 12, right: 15, left: -22, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient
                              id="fill"
                              x1="0"
                              x2="0"
                              y1="0"
                              y2="1"
                            >
                              <stop stopColor={colors[0]} stopOpacity=".2" />
                              <stop
                                offset="1"
                                stopColor={colors[0]}
                                stopOpacity=".01"
                              />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            vertical={false}
                            strokeDasharray="4 4"
                            stroke="#e2e7ee"
                          />
                          <XAxis
                            axisLine={false}
                            tickLine={false}
                            dataKey="date"
                            dy={8}
                            minTickGap={14}
                          />
                          <YAxis
                            allowDecimals={false}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip />
                          <Area
                            type="monotone"
                            dataKey="전체"
                            stroke={colors[0]}
                            strokeWidth={2.6}
                            fill="url(#fill)"
                            dot={{ r: 3, fill: "white" }}
                            isAnimationActive={false}
                          />
                          <Area
                            type="monotone"
                            dataKey="불만"
                            stroke="#f48661"
                            strokeWidth={2.3}
                            dot={{ r: 2, fill: "white" }}
                            fill="none"
                            isAnimationActive={false}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="panel">
                      <h2>
                        불만 유형별 분포 <span className="spacer" />
                        <small>건수 기준</small>
                      </h2>
                      <div className="donuts">
                        <div className="ring">
                          <ResponsiveContainer>
                            <PieChart>
                              <Pie
                                data={issues}
                                dataKey="value"
                                nameKey="label"
                                startAngle={90}
                                endAngle={-270}
                                innerRadius="70%"
                                outerRadius="97%"
                                isAnimationActive={false}
                                onClick={(_, i) =>
                                  reviews("불만", "", issues[i].label)
                                }
                              >
                                {issues.map((x, i) => (
                                  <Cell key={i} fill={colors[i]} />
                                ))}
                              </Pie>
                            </PieChart>
                          </ResponsiveContainer>
                          <div>
                            <strong>{negative.length}</strong>
                            <small>불만 리뷰</small>
                          </div>
                        </div>
                        <div className="legend">
                          {issues.map((x, i) => (
                            <button
                              key={i}
                              onClick={() => reviews("불만", "", x.label)}
                            >
                              <i style={{ background: colors[i] }} />
                              {x.label}
                              <b>{x.value}</b>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="panel">
                    <h2>
                      상품별 불만 현황 <small>불만 건수순</small>
                      <span className="spacer" />
                      <button className="plain" onClick={() => navigate(2)}>
                        자동화 설정 <ChevronRight />
                      </button>
                    </h2>
                    {table(ranked)}
                  </div>
                  <p>
                    집계 기준일 {last} · 등록된 리뷰 기준 · 10건 미만은 소표본 ·
                    원인과 실제 매출 영향은 별도 확인이 필요합니다.
                  </p>
                  {page === 6 && (
                    <div className="panel">
                      <h2>배치 전체 검토 기록</h2>검토 {s.logs.length}회 · 분류
                      변경 {s.logs.filter((x) => x.before !== x.after).length}회
                      · 유효 승인본{" "}
                      {
                        s.drafts.filter(
                          (d) => d.approved && d.rev === d.current,
                        ).length
                      }
                      건
                      {s.drafts
                        .filter((d) => d.approved && d.rev === d.current)
                        .map((d) => (
                          <article key={d.id}>
                            <b>
                              {d.kind} · {d.product} · {d.rid}
                            </b>
                            <p>{d.body}</p>
                          </article>
                        ))}
                      <p>
                        분류 처리 {s.batch.ms} ms · 사람 검토 시간과 절감률은
                        별도 측정 전입니다.
                      </p>
                    </div>
                  )}
                </>
              )}
              {page === 1 && (
                <div className="panel">
                  <div className="row tabs">
                    {[
                      "전체",
                      "검토 대기",
                      "안전 신호",
                      "검토 완료",
                      "불만",
                    ].map((f) => (
                      <button
                        className={f === filter ? "primary" : ""}
                        key={f}
                        onClick={() => filt(f)}
                      >
                        {f}
                      </button>
                    ))}
                    <div className="spacer" />
                    <label>
                      <input
                        type="checkbox"
                        checked={allTime}
                        onChange={(e) => all(e.target.checked)}
                      />
                      전체 기간
                    </label>
                  </div>
                  <div className="row filters">
                    <div className="search">
                      <Search />
                      <input
                        placeholder="상품명, 원문, 리뷰 ID 검색"
                        value={q}
                        onChange={(e) => search(e.target.value)}
                      />
                    </div>
                    <select
                      value={product}
                      onChange={(e) => select(e.target.value)}
                    >
                      <option value="">모든 상품</option>
                      {[...new Set(pool.map((r) => r.product))].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                    <select
                      value={label}
                      onChange={(e) => choose(e.target.value)}
                    >
                      <option value="">모든 분류</option>
                      {s.labels.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                    <button onClick={() => reviews()}>
                      <RefreshCcw />
                      초기화
                    </button>
                  </div>
                  <h2>
                    리뷰 {fmt(shown.length)}건 <small>안전 신호와 최신순</small>
                  </h2>
                  {shown.slice(0, limit).map((x) => (
                    <button
                      key={x.id}
                      className="review"
                      onClick={() => open(x)}
                    >
                      <div>
                        <small>
                          {x.rid}　{x.dt}　
                          <span className="stars">{"★".repeat(x.stars)}</span>
                        </small>
                        <b>{x.product}</b>
                      </div>
                      <div>
                        <span>{x.text}</span>
                        <small>
                          {x.rev ? "검토 완료" : x.reason || "규칙 분류"}
                        </small>
                      </div>
                      <em className={x.danger ? "red" : ""}>{x.label}</em>
                      <ChevronRight />
                    </button>
                  ))}
                  {!shown.length && (
                    <p>
                      해당 조건에 맞는 리뷰가 없습니다. 필터 또는 분석 기간을
                      변경하세요.
                    </p>
                  )}
                  {shown.length > limit && (
                    <button onClick={() => more(limit + 30)}>
                      30건 더 보기
                    </button>
                  )}
                </div>
              )}
              {page === 2 && (
                <>
                  <Builder
                    key={s.batch.id + "-" + days}
                    batch={s.batch.id}
                    days={days}
                    viewer={identity.role === "viewer"}
                    show={(p, l) => reviews("불만", p, l)}
                    done={() => load()}
                  />
                  <div className="panel">
                    <h2>분석 대상</h2>
                    {table(ranked)}
                  </div>
                </>
              )}
              {page === 3 && (
                <div className="panel">
                  <h2>
                    승인 대기 {queue.length}건 <span className="spacer" />
                    {admin && (
                      <a className="button" href={"/api/export/" + s.batch.id}>
                        <FileDown />
                        승인본 CSV
                      </a>
                    )}
                  </h2>
                  {!s.drafts.length && (
                    <article>
                      <p>
                        리뷰를 열고 개선 요청, 고객 답변 또는 광고 문구를
                        작성하세요.
                      </p>
                      <button onClick={() => reviews()}>
                        리뷰 선택 <ArrowRight />
                      </button>
                    </article>
                  )}
                  {s.drafts.map((x) => (
                    <button
                      className="review"
                      key={x.id}
                      onClick={() => editor(x)}
                    >
                      <div>
                        <b>{x.kind}</b>
                        <small>{x.product}</small>
                      </div>
                      <div>
                        {x.body.slice(0, 80)}
                        <small>{x.source}</small>
                      </div>
                      <em>
                        {x.rev !== x.current
                          ? "근거 변경"
                          : x.approved
                            ? "승인 완료"
                            : "승인 대기"}
                      </em>
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              )}
              {page === 8 && (
                <Performance
                  key={s.batch.id}
                  initial={saleFilter}
                  batch={s.batch.id}
                  reviews={s.reviews}
                  admin={admin}
                  investigate={(product, days) => {
                    requestSales({ product, days });
                    navigate(-1);
                  }}
                />
              )}
              {page === 7 && (
                <>
                  <Monitor admin={admin} />
                  <Research admin={admin} />
                  <Market key={s.batch.id} batch={s.batch.id} />
                </>
              )}
              {page === 4 && lab && (
                <>
                  <Trial labels={s.labels} rows={lab.rows} />
                  <div className="panel">
                    <h2>
                      리뷰 분류 실험 <span className="spacer" />
                      <button
                        disabled={!admin}
                        onClick={() =>
                          action("모델 재평가 중 · 최대 수 분", async () => {
                            const next = await api("experiment", {});
                            report(next);
                            msg(
                              "실험 결과를 저장했어요. 최근 실행 기록에서 비교할 수 있어요.",
                            );
                          })
                        }
                      >
                        <RefreshCcw />
                        다시 실험
                      </button>
                    </h2>
                    <p>
                      수기 라벨 28건 · 유형별 4건 · {lab.model} · 동일한 가상
                      예시를 반복 사용한 개발 실험입니다. 실제 고객 데이터에
                      대한 성능은 검증 전입니다.
                    </p>
                    <div className="scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>분류 방식</th>
                            <th>정답</th>
                            <th>정확도</th>
                            <th>Macro F1</th>
                            <th>안전 사례 오분류</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.keys(lab.methods).map((k) => (
                            <tr key={k}>
                              <td>
                                {k === "base"
                                  ? "키워드 V1"
                                  : k === "rules"
                                    ? "문맥 규칙 V2 · 기본"
                                    : "규칙 + LLM 제안"}
                              </td>
                              <td>{lab.methods[k].correct} / 28</td>
                              <td>{pct(rate(lab.methods[k].correct, 28))}</td>
                              <td>{lab.methods[k].macro.toFixed(3)}</td>
                              <td>
                                {
                                  lab.rows.filter(
                                    (x: any) => x.danger && x[k] !== x.gold,
                                  ).length
                                }{" "}
                                / {lab.rows.filter((x: any) => x.danger).length}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <article>
                      <b>출력 형식 실험 · 단일 번호 → JSON</b>
                      <p>
                        모델 오류 및 규칙 대체{" "}
                        {lab.first?.rows.filter((x: any) => x.error).length}건 →{" "}
                        {lab.rows.filter((x: any) => x.error).length}건 · 검토
                        대상 {lab.rows.filter((x: any) => x.reason).length} /
                        28건 · 총 {Math.round(lab.ms)} ms
                      </p>
                      <p>
                        형식 검증과 분류 정확도를 분리했습니다. 혼합 방식은 검토
                        대상만 모델에 보내고 오류가 나면 규칙 결과를 유지합니다.
                        실제 검토함은 모델 의견을 자동 반영하지 않습니다.
                      </p>
                    </article>
                    {lab.history?.length > 0 && (
                      <details open>
                        <summary>최근 실행 기록 · 규칙 + LLM 제안</summary>
                        <p>
                          최근 20회까지 저장합니다. 모델 응답이 없는 사례는
                          규칙으로 대체하며 정답 수에 포함합니다.
                        </p>
                        <div className="scroll">
                          <table>
                            <thead>
                              <tr>
                                <th>실행 시각 (UTC)</th>
                                <th>모델</th>
                                <th>정답</th>
                                <th>Macro F1</th>
                                <th>대체 / 호출</th>
                                <th>소요 시간</th>
                              </tr>
                            </thead>
                            <tbody>
                              {lab.history.map(
                                (run: {
                                  id: number;
                                  created: string;
                                  model: string;
                                  correct: number;
                                  total: number;
                                  macro: number;
                                  errors: number;
                                  calls: number;
                                  ms: number;
                                }) => (
                                  <tr key={run.id}>
                                    <td>{run.created}</td>
                                    <td>{run.model}</td>
                                    <td>
                                      {run.correct} / {run.total}
                                    </td>
                                    <td>{run.macro.toFixed(3)}</td>
                                    <td className={run.errors ? "red" : ""}>
                                      {run.errors} / {run.calls}
                                    </td>
                                    <td>{fmt(Math.round(run.ms))} ms</td>
                                  </tr>
                                ),
                              )}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    )}
                    <details>
                      <summary>유형별 정밀도 / 재현율</summary>
                      {Object.keys(lab.methods).map((k) => (
                        <article key={k}>
                          <b>{k}</b>
                          {lab.methods[k].scores.map((x: any) => (
                            <p key={x.label}>
                              {x.label}　{pct(100 * x.p)} / {pct(100 * x.r)}
                            </p>
                          ))}
                        </article>
                      ))}
                    </details>
                  </div>
                  <div className="panel">
                    <h2>평가 사례 대조</h2>
                    <div className="scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>원문</th>
                            <th>정답</th>
                            <th>V1</th>
                            <th>V2</th>
                            <th>혼합</th>
                          </tr>
                        </thead>
                        <tbody>
                          {lab.rows.map((x: any, i: number) => (
                            <tr key={i}>
                              <td>{x.text}</td>
                              {["gold", "base", "rules", "hybrid"].map((k) => (
                                <td
                                  key={k}
                                  className={x[k] !== x.gold ? "red" : ""}
                                >
                                  {x[k]}
                                  {k === "hybrid" && x.error ? " (대체)" : ""}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
              {page === 5 && admin && <Audit />}
              {page === 5 && (
                <>
                  <div className="panel">
                    <h2>
                      {identity.demo ? "체험 데이터" : "파일 가져오기"}{" "}
                      <span className="spacer" />
                      <a className="button" href="/api/sample">
                        <FileDown />
                        예제 CSV
                      </a>
                    </h2>
                    {identity.demo ? (
                      <p>
                        체험판에서는 제공된 가상 자료만 사용합니다. 직접 파일
                        업로드, 외부 모델 사용 및 최종 승인은 지원하지 않습니다.
                      </p>
                    ) : (
                      <>
                        <p>
                          UTF-8 CSV 또는 XLSX 첫 시트 · 5MB 이하 · 최대 5,000행
                        </p>
                        <article>
                          리뷰ID　 /　 날짜 (YYYY-MM-DD)　 /　 상품명　 /　 별점
                          (1~5)　 /　 리뷰
                        </article>
                        <p>
                          업로드한 데이터는 이 컴퓨터의 SQLite에 남습니다.
                          전화번호와 이메일을 일부 가리지만 모든 개인정보를 찾을
                          수는 없습니다. 익명화한 자료만 사용하세요.
                        </p>
                      </>
                    )}
                  </div>
                  <div className="panel">
                    <h2>{s.batch.name}</h2>분류 {fmt(s.reviews.length)}건　제외{" "}
                    {s.batch.errors.length}건　분류 및 DB 입력 {s.batch.ms} ms
                    <p>
                      마지막 날짜 {last} · 상단에서 다른 데이터로 전환할 수
                      있습니다.
                    </p>
                    {s.batch.errors.map((x) => (
                      <p key={x}>{x}</p>
                    ))}
                    <button onClick={() => reviews("전체", "", "", true)}>
                      모든 리뷰 보기 <ArrowRight />
                    </button>
                  </div>
                  <div className="panel">
                    <h2>변경 이력 {s.logs.length}건</h2>
                    {s.logs.map((x) => (
                      <article key={x.id}>
                        {x.rid}　{x.before} → {x.after}　{x.note}
                        <small>　{x.created} UTC</small>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </section>
          </main>
        </>
      )}
      {(r || draft) && (
        <div className="shade" onClick={close}>
          <div
            className="drawer"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>
              {r ? "리뷰 상세" : "초안 검토"}
              <span className="spacer" />
              <button onClick={close} aria-label="닫기">
                <X />
              </button>
            </h2>
            <small>
              {(r || draft)?.rid}　{(r || draft)?.product}
            </small>
            <article>{(r || draft)?.text}</article>
            {r && (
              <>
                <div className="row">
                  <em>{r.label}</em>
                  <span className="stars">{"★".repeat(r.stars)}</span>
                  <small>{r.dt}</small>
                </div>
                <p>{r.rev ? "검토 완료" : r.reason || "규칙으로 분류됨"}</p>
                <button
                  disabled={identity.demo || identity.role === "viewer"}
                  onClick={() =>
                    action("로컬 모델에 분류 요청 중", async () => {
                      const a = await api("suggest/" + r.id, {});
                      suggest(a.label + " · " + a.ms + " ms");
                    })
                  }
                >
                  <Sparkles />
                  {identity.demo
                    ? "AI 의견은 로컬 버전에서 제공"
                    : "AI 의견 받기"}
                </button>
                {hint && <article>모델 제안　{hint}</article>}
                <h3>담당자 검토</h3>
                <div className="row">
                  <select
                    value={choice}
                    onChange={(e) => change(e.target.value)}
                  >
                    {s.labels.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <input
                    value={note}
                    placeholder="판단 사유 (필수)"
                    maxLength={200}
                    onChange={(e) => reason(e.target.value)}
                  />
                </div>
                <p>검토를 저장하면 이전 초안은 내보내기에서 제외됩니다.</p>
                <button
                  className="primary"
                  disabled={!note.trim() || identity.role === "viewer"}
                  onClick={() =>
                    action("저장 중", async () => {
                      await api("review/" + r.id, {
                        label: choice,
                        note,
                        rev: r.rev,
                      });
                      await load();
                      reason("");
                      msg("검토 결과를 집계에 반영했어요.");
                    })
                  }
                >
                  <Check />
                  검토 저장
                </button>
                <hr />
                <h3>업무 초안 만들기</h3>
                {pending(r) ? (
                  <p>분류를 확인하고 저장한 뒤 초안을 생성하세요.</p>
                ) : (
                  <>
                    <select
                      aria-label="초안 생성 방식"
                      value={cloud ? "cloud" : llm ? "local" : "template"}
                      onChange={(e) => {
                        enable(e.target.value === "local");
                        setCloud(e.target.value === "cloud");
                      }}
                    >
                      <option value="template">규칙 템플릿</option>
                      <option disabled={identity.demo} value="local">
                        로컬 AI · {s.model}
                      </option>
                      <option disabled={!admin || !s.cloud} value="cloud">
                        Claude · {s.cloud ? "유료 API" : "연결 안 됨"}
                      </option>
                    </select>
                    <p>
                      {cloud
                        ? "상품명과 분류만 전송합니다. 개인 정보가 없는지 확인하세요."
                        : llm
                          ? "로컬 모델은 답변에 수 분이 걸릴 수 있습니다."
                          : "템플릿을 사용하면 모델 호출 없이 초안을 만듭니다."}
                    </p>
                    <div className="row">
                      {["개선 요청", "CS 답변", "광고 문구"].map((x) => (
                        <button
                          key={x}
                          disabled={identity.role === "viewer"}
                          onClick={() => gen(r, x)}
                        >
                          {x}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {s.logs
                  .filter((x) => x.rid === r.rid)
                  .map((x) => (
                    <p key={x.id}>
                      {x.before} → {x.after} · {x.note}
                    </p>
                  ))}
              </>
            )}
            {draft && (
              <>
                <h3>{draft.kind}</h3>
                <small>{draft.source}</small>
                <textarea
                  rows={10}
                  maxLength={3000}
                  readOnly={!!draft.approved || draft.current !== draft.rev}
                  value={body}
                  onChange={(e) => write(e.target.value)}
                />
                {draft.kind === "광고 문구" &&
                  !draft.approved &&
                  draft.current === draft.rev && (
                    <AdChecker id={draft.id} text={body} write={write} />
                  )}
                <p>
                  가격·효능·미확인 조치 표현과 연락처를 검사합니다. 사실관계는
                  원문과 직접 대조하세요. 승인해도 외부로 발송되지 않습니다.
                </p>
                {draft.current !== draft.rev ? (
                  <button
                    onClick={() =>
                      open(s.reviews.find((x) => x.id === draft.review)!)
                    }
                  >
                    근거 변경 · 원문에서 재작성
                  </button>
                ) : draft.approved ? (
                  <em>승인 완료</em>
                ) : (
                  <button
                    disabled={!admin}
                    className="primary"
                    onClick={() =>
                      action("승인 중", async () => {
                        await api("approve/" + draft.id, { body });
                        await load();
                        close();
                        msg("승인본 CSV에 포함됐어요.");
                      })
                    }
                  >
                    <Check />
                    {admin ? "확인 후 승인" : "관리자만 승인 가능"}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {busy && (
        <div className="busy">
          <span>{busy}</span>
        </div>
      )}
      {toast && (
        <div className="toast" role="status" onClick={() => msg("")}>
          {toast}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <Login>{(identity) => <App identity={identity} />}</Login>,
);
