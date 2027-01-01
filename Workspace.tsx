import { browserStorage } from "./storage";
import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  History,
  ListChecks,
  TrendingUp,
  Save,
  ArrowUp,
  ArrowUpRight,
  ArrowRight,
  Plus,
  SlidersHorizontal,
  PanelRight,
  X,
  Check,
  Bookmark,
  Library,
  LayoutGrid,
  Copy,
  FileText,
  FileSpreadsheet,
  Undo2,
  Trash2,
  RotateCcw,
  Download,
  Paperclip,
  ChevronDown,
  MessagesSquare,
  ChevronRight,
  Search,
} from "lucide-react";
import { Store, Review, fmt, pct, rate, analyze } from "./analytics";
import { api, Identity } from "./extensions";
import "./workspace.css";
import { ChannelChart, Report } from "./Commerce";

type Scope = {
  product: string;
  topic: string;
  days: number;
  keyword: string;
  stars: number;
  broad: boolean;
  exclude: number[];
  docs: string[];
  top: number;
};
const bothTopic = "포장과 배송 지연 동시 언급";
type Document = {
  title: string;
  body: string;
  source: string;
  references?: number[];
};
type AgentReport = {
  elapsed: number;
  threshold: number;
  alerts: number[];
  trace: { tool: string; detail: string }[];
};
type Signal = {
  product: string;
  topic: string;
  count: number;
  total: number;
  then: number;
  before: number;
  delta: number;
};
type Snapshot = { time: number; turns: Turn[] };
function stored<T>(key: string, fallback: T): T {
  try {
    const str = browserStorage().getItem(key);
    return str ? JSON.parse(str) : fallback;
  } catch {
    return fallback;
  }
}
const assignment =
  "최근 7일 급증한 불만을 찾아 관련 언급까지 확인하고 담당 팀별 초안을 만들어 줘";
type Result = {
  clues?: Record<string, number>;
  sales?: Report;
  salesLink?: boolean;
  marketLink?: boolean;
  observed?: string;
  offers?: { title: string; url: string; unit: number; price: number }[];
  agent?: AgentReport;
  scope: Scope;
  message: string;
  model?: string;
  context?: string;
  summary?: string;
  span: string;
  prevSpan: string;
  total: number;
  count: number;
  before: number;
  then: number;
  ids: number[];
  extra: number[];
  prior: number[];
  tasks: { product: string; topic: string; count: number; detail: string }[];
  documents: Document[];
};
type Turn = Result & { question: string; rev: number };
type Rule = { scope: Scope; name: string; batch: number; reason: string };
const blank: Scope = {
  product: "",
  topic: "불만",
  days: 7,
  broad: false,
  keyword: "",
  stars: 0,
  exclude: [],
  docs: [],
  top: 2,
};
const forms = [
  "물류 요청서",
  "마케팅 검토",
  "상품 기획",
  "팀 보고서",
  "CS 답변",
  "광고 문구",
];
const period = (s: Scope) => (s.days ? "최근 " + s.days + "일" : "전체 기간");
const title = (s: Scope) =>
  [
    s.product || "전체 상품",
    period(s),
    s.topic,
    s.broad && "관련 언급 포함",
    s.keyword && "‘" + s.keyword + "’",
    s.stars && s.stars + "점 이하",
    s.exclude.length && s.exclude.length + "건 제외",
  ]
    .filter(Boolean)
    .join(" · ");
const firstQuestion = "다음 주에 꼭 봐야 할 일 두 개만 알려줘";
function Ribbon() {
  return (
    <svg className="nxRibbon" viewBox="0 0 240 112" aria-hidden="true">
      {Array.from({ length: 38 }, (_, i) => {
        const a = i / 37,
          t = Math.PI * 2 * a;
        return (
          <path
            key={i}
            d={`M ${16 + 14 * a} ${59 + 8 * Math.sin(t)} C ${49 + 27 * a} ${60 - 55 * a}, ${57 + 18 * a} ${-60 + 128 * a}, 117 ${44 + 21 * Math.sin(t)} S ${179 + 8 * a} ${124 - 143 * a}, ${224 - 17 * a} ${29 + 8 * Math.cos(t)}`}
            fill="none"
            stroke="currentColor"
            strokeWidth=".95"
            opacity=".78"
          />
        );
      })}
    </svg>
  );
}
function Dialog({
  name,
  close,
  children,
}: {
  name: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="nxDialog"
      ref={ref}
      aria-label={name}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <div className="nxLine">
          <strong>{name}</strong>
          <button aria-label="닫기" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Compare({
  turn: t,
  pick,
}: {
  turn: Turn;
  pick: (view: string) => void;
}) {
  return (
    <div className="nxGraph">
      {[
        [t.span, t.count, t.total, "현재"],
        [t.prevSpan, t.then, t.before, "직전"],
      ].map(
        ([range, n, base, name]) =>
          range && (
            <button
              key={name}
              title={String(range)}
              onClick={() => pick(String(name))}
            >
              <span>
                {name}{" "}
                <small>
                  {String(range).slice(5, 10)} – {String(range).slice(-5)}
                </small>
              </span>
              <div>
                <i style={{ width: pct(rate(+n, +base)) }} />
              </div>
              <span>
                {base ? (
                  <>
                    {n} / {base}　<b>{pct(rate(+n, +base))}</b>
                  </>
                ) : (
                  "자료 없음"
                )}
              </span>
            </button>
          ),
      )}
    </div>
  );
}

type Props = {
  s: Store;
  identity: Identity;
  pages: string[];
  navigate: (i: number) => void;
  open: (r: Review) => void;
  load: (id: number) => Promise<Store>;
  msg: (s: string) => void;
  active: boolean;
  salesPage: (product?: string, days?: number) => void;
  requested?: { product: string; days: number };
  consumed: () => void;
};
export function Workspace({
  s,
  identity,
  pages,
  navigate,
  open,
  load,
  msg,
  active,
  salesPage,
  requested,
  consumed,
}: Props) {
  const [problem, setProblem] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]),
    [text, setText] = useState(""),
    [modal, setModal] = useState(""),
    [waiting, wait] = useState(""),
    [creative, mode] = useState(false);
  const [salesRev, salesVersion] = useState<number>();
  const [agent, setAgent] = useState(false);
  const [withModel, setWithModel] = useState(!identity.demo);
  const abort = useRef<AbortController>();
  const [signals, setSignals] = useState<Signal[]>([]);
  const [previewLimit, preview] = useState(5);
  const canRun = identity.role !== "viewer";
  function switchMode(next: "analysis" | "chat" | "agent") {
    setAgent(next === "agent");
    mode(next === "chat");
    input.current?.focus();
  }
  const [selected, select] = useState(-1),
    [tab, show] = useState("현재"),
    [search, find] = useState(""),
    [limit, more] = useState(24);
  const [filter, setFilter] = useState(blank),
    [ruleName, name] = useState(""),
    [reason, note] = useState(""),
    [replaying, replay] = useState(false);
  const [file, attach] = useState<File>(),
    [columns, setColumns] = useState<string[]>([]),
    [fields, setFields] = useState<string[]>([]),
    [mapping, map] = useState<number[]>([]);
  const key =
    "nx.criteria.v1." + (identity.team ? "team." : "personal.") + identity.user;
  const notebookKey = key + ".talks." + s.batch.id;
  const [snapshots, setSnapshots] = useState<Snapshot[]>(() =>
    stored(notebookKey, []),
  );
  const [threshold, setThreshold] = useState(() => stored(key + ".growth", 5));
  function remember(next: Snapshot[]) {
    try {
      browserStorage().setItem(notebookKey, JSON.stringify(next));
      setSnapshots(next);
      return true;
    } catch {
      setProblem("저장 공간을 확인해 주세요.");
      return false;
    }
  }
  const [rules, setRules] = useState<Rule[]>(() => {
    try {
      return JSON.parse(browserStorage().getItem(key) || "[]");
    } catch {
      return [];
    }
  });
  const input = useRef<HTMLTextAreaElement>(null),
    picker = useRef<HTMLInputElement>(null),
    stream = useRef<HTMLDivElement>(null);
  const products = useMemo(
    () => [...new Set(s.reviews.map((r) => r.product))].sort(),
    [s],
  );
  const byId = useMemo(() => new Map(s.reviews.map((r) => [r.id, r])), [s]);
  const calc = useMemo(() => analyze(s, 7), [s]);
  const rev = s.reviews.reduce((n, r) => n + r.rev, 0);
  useEffect(() => {
    let current = true;
    if (active)
      api("signals/" + s.batch.id + "?threshold=" + threshold)
        .then((x) => {
          if (current) {
            setSignals(x.changes);
            salesVersion(x.salesRevision);
          }
        })
        .catch(() => {
          if (current) setSignals([]);
        });
    return () => {
      current = false;
    };
  }, [s.batch.id, threshold, rev, active]);
  const current = turns[selected],
    last = turns.at(-1),
    scope = last?.scope || blank;
  const invalid = !!filter.product && !products.includes(filter.product);
  const full = turns.length > 0;
  const evidence = current
    ? tab === "직전"
      ? current.prior
      : tab === "제외"
        ? current.scope.exclude
        : current.ids
    : [];
  const extras = new Set(current?.extra);
  const [grouped, groupText] = useState(false);
  const shown = evidence
    .map((id) => byId.get(id))
    .filter(
      (r): r is Review =>
        !!r &&
        (r.rid + " " + r.product + " " + r.text)
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    );
  const repeated = new Map<string, Review[]>();
  if (grouped)
    for (const r of shown) {
      if (!repeated.has(r.text)) repeated.set(r.text, []);
      repeated.get(r.text)!.push(r);
    }
  const visible = grouped
    ? Array.from(repeated.values(), (rs) => rs[0])
    : shown;
  const admin = identity.role === "admin";
  const samples = calc.now.filter((r) => r.danger);
  const alert = samples[0];
  const group = useMemo(() => {
    const pairs = new Map<string, Review[]>();
    for (const r of calc.now)
      if (r.label !== "일반" && !r.danger) {
        const k = JSON.stringify([r.product, r.label]);
        if (!pairs.has(k)) pairs.set(k, []);
        pairs.get(k)!.push(r);
      }
    return [...pairs.values()].sort((a, b) => b.length - a.length)[0];
  }, [calc]);
  useEffect(() => {
    if (!active || !stream.current) return;
    const box = stream.current;
    const latest = box.querySelector(".nxTurn:last-of-type");
    if (last?.sales && latest && !waiting) {
      box.scrollTop +=
        latest.getBoundingClientRect().top -
        box.getBoundingClientRect().top -
        12;
    } else box.scrollTop = box.scrollHeight;
  }, [turns.length, active, waiting]);
  useEffect(() => {
    find("");
    groupText(false);
    more(24);
  }, [selected, tab]);
  function close() {
    setProblem("");
    setModal("");
  }
  function panel(i: number, t: string) {
    select(i);
    show(t);
  }
  function reset() {
    setAgent(false);
    setTurns([]);
    setText("");
    select(-1);
    mode(false);
    close();
  }
  async function busy(label: string, job: () => Promise<void>) {
    if (waiting) return;
    setProblem("");
    wait(label);
    try {
      await job();
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        msg(
          "응답 대기를 중단했어요. 서버에서 진행 중인 계산은 끝날 수 있습니다.",
        );
        return;
      }
      if (modal) setProblem((e as Error).message);
      else msg((e as Error).message);
    } finally {
      wait("");
    }
  }
  function ask(
    question: string,
    run?: Scope,
    view = "",
    useAI = false,
    delegate = false,
    performanceRequest = false,
  ) {
    if (!question.trim() || waiting) return;
    busy(
      delegate
        ? withModel
          ? "기기에서 조사 계획을 세우고 있습니다…"
          : "근거와 문서를 확인하고 있습니다…"
        : useAI
          ? "기기에서 작성 중…"
          : "원문 확인 중…",
      async () => {
        const controller = new AbortController();
        abort.current = controller;
        const r: Result = delegate
          ? await api(
              "agent/" + s.batch.id,
              {
                question: question.trim(),
                follow_sales: !!last?.sales && !run,
                scope: run || scope,
                threshold,
                revision: rev,
                use_model: withModel,
              },
              controller.signal,
            )
          : await api(
              "ask/" + s.batch.id,
              {
                scope: run || scope,
                question: question.trim(),
                run: !!run && !performanceRequest,
                follow_sales: !!last?.sales && !run && !useAI,
                creative: useAI,
                history: useAI
                  ? turns
                      .slice(-3)
                      .flatMap((t) => [
                        t.question.slice(0, 400),
                        (
                          t.message +
                          " " +
                          (t.summary || "") +
                          " " +
                          (t.documents || []).map((d) => d.body).join(" ")
                        ).slice(0, 400),
                      ])
                  : [],
              },
              controller.signal,
            );
        if (identity.demo && r.message.includes("자유 대화")) {
          r.message =
            "체험판에서는 리뷰 분석과 업무 맡기기를 사용할 수 있어요. 상품명, 기간, 확인할 문제를 포함해 질문해 주세요.";
        }
        if (r.sales) salesVersion(r.sales.revision);
        setTurns((ts) => [...ts, { ...r, question, rev }]);
        setText((previous) =>
          previous.trim() === question.trim() ? "" : previous,
        );
        close();
        if (!useAI) mode(false);
        if (!delegate) setAgent(false);
        if (r.summary) {
          if (r.model) {
            if (window.innerWidth >= 1040) panel(turns.length, "문서");
            else select(-1);
          } else if (
            r.documents.length &&
            (!delegate || window.innerWidth >= 1040)
          )
            panel(turns.length, "문서");
          else if (view || selected >= 0 || window.innerWidth >= 1040)
            panel(turns.length, view || "현재");
        } else if (delegate || window.innerWidth < 1040) select(-1);
      },
    );
  }
  useEffect(() => {
    if (!active || !requested || waiting) return;
    consumed();
    setAgent(canRun);
    mode(false);
    const selectedScope = { ...blank, ...requested };
    const question =
      (requested.product || "전체 상품") +
      " · 최근 " +
      requested.days +
      "일 매출과 광고비, 반품률 비교";
    ask(question, selectedScope, "", false, canRun, true);
  }, [requested, active, waiting]);
  function filterFor(sc: Scope, saved?: Rule) {
    setFilter(sc);
    replay(!!saved);
    note(saved?.reason || "");
    setModal("분석 조건");
  }
  function saveRules(next: Rule[]) {
    try {
      browserStorage().setItem(key, JSON.stringify(next));
      setRules(next);
      return true;
    } catch {
      msg("브라우저에 저장하지 못했어요.");
      return false;
    }
  }
  function save(sc: Scope) {
    setFilter(sc);
    name(
      [sc.product || "전체 상품", sc.topic, sc.docs.join(" · ")]
        .filter(Boolean)
        .join(" / "),
    );
    note("");
    setModal("기준 저장");
  }
  function read(file: File) {
    if (!admin) return;
    if (file.size > 5000000) return msg("5MB 이하의 파일을 선택해 주세요.");
    busy("열 이름 확인 중…", async () => {
      const result = await api(
        "import?preview=true&name=" + encodeURIComponent(file.name),
        file,
      );
      attach(file);
      setColumns(result.columns);
      setFields(result.fields);
      map(result.mapping);
      setModal("리뷰 열 연결");
    });
  }
  function changeBatch(id: number) {
    if (id === s.batch.id) return;
    if (
      full &&
      !confirm("파일을 바꾸면 이 대화와 편집한 메모가 닫힙니다. 계속할까요?")
    )
      return;
    busy("파일 전환 중…", async () => {
      await load(id);
    });
  }
  function editDoc(i: number, body: string) {
    setTurns((ts) =>
      ts.map((t, j) =>
        j !== selected
          ? t
          : {
              ...t,
              documents: t.documents.map((d, k) =>
                k !== i ? d : { ...d, body },
              ),
            },
      ),
    );
  }
  function memo(d: Document) {
    return [
      d.title + " · 검토용 초안",
      s.batch.name,
      d.body.includes(current.summary || "") ? "" : current.summary,
      d.source,
      "",
      d.body,
    ].join("\n");
  }
  function download(d: Document) {
    const a = document.createElement("a"),
      url = URL.createObjectURL(
        new Blob([memo(d)], { type: "text/plain;charset=utf-8" }),
      );
    a.href = url;
    a.download = "NEXUS-" + d.title + ".txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }
  const waitNotice = waiting && (
    <span role="status" className="nxWaiting">
      {waiting}
      {(agent || creative) && abort.current && (
        <button onClick={() => abort.current?.abort()}>대기 중단</button>
      )}
    </span>
  );
  const composer = (
    <div className="nxComposer">
      <textarea
        aria-label="질문"
        autoFocus
        ref={input}
        value={text}
        maxLength={1500}
        rows={full ? 2 : 3}
        placeholder={
          last?.sales && !creative
            ? "이어서 물어보세요. 예를 들어 “그럼 14일은?”"
            : agent
              ? "급증한 문제를 찾아 원문을 확인하고 담당 팀별 초안을 만들어 줘"
              : creative
                ? "기획 아이디어를 나누거나, 방금 만든 문장을 다듬어 보세요"
                : full
                  ? "이어서 물어보세요. 예를 들어 “관련 언급도 포함해 줘”"
                  : admin
                    ? "파일을 끌어다 놓거나 바로 질문하세요."
                    : "선택한 파일의 리뷰에 대해 질문하세요."
        }
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing &&
            e.keyCode !== 229
          ) {
            e.preventDefault();
            ask(text, undefined, "", creative, agent);
          }
        }}
      />
      <div className="nxControls">
        {admin && (
          <button
            onClick={() => picker.current?.click()}
            title="CSV 또는 XLSX 첨부"
            aria-label="리뷰 파일 첨부"
          >
            <Paperclip />
            <span>파일</span>
          </button>
        )}
        <button title="분석 조건" onClick={() => filterFor(scope)}>
          <SlidersHorizontal />
          <span>조건</span>
        </button>
        <div className="nxGrow" />
        {identity.role !== "viewer" && (
          <div className="nxModes" role="group" aria-label="대화 방식">
            <button
              disabled={!!waiting}
              aria-pressed={!creative && !agent}
              onClick={() => {
                switchMode("analysis");
              }}
            >
              리뷰 분석
            </button>
            <button
              className="nxDelegate"
              disabled={!!waiting}
              aria-pressed={agent}
              onClick={() => switchMode("agent")}
            >
              업무 맡기기
            </button>
            {!identity.demo && (
              <button
                disabled={!!waiting}
                aria-pressed={creative}
                onClick={() => {
                  switchMode("chat");
                }}
              >
                자유 대화
              </button>
            )}
          </div>
        )}
        <button
          className="nxSubmit"
          aria-label="질문 보내기"
          disabled={!!waiting || !text.trim()}
          onClick={() => ask(text, undefined, "", creative, agent)}
        >
          <ArrowUp />
        </button>
      </div>
    </div>
  );
  const hint = agent ? (
    <div className="nxPlanOptions">
      {!identity.demo && (
        <label>
          <input
            type="checkbox"
            checked={withModel}
            disabled={!!waiting}
            onChange={(e) => setWithModel(e.target.checked)}
          />
          로컬 AI 계획
        </label>
      )}
      <button
        onClick={() => {
          preview(threshold);
          setModal("증가 기준");
        }}
      >
        증가 기준 +{threshold}%p
      </button>
      <span>
        {withModel
          ? "요청문만 기기 내 모델에 전달 · 실패 시 규칙 사용"
          : "규칙으로 조사해 원문과 팀별 초안을 제안합니다"}
      </span>
    </div>
  ) : creative ? (
    "기기 내 " +
    s.model +
    "에 최근 대화와 집계, 원문 최대 3건을 보냅니다. 답변은 검토해 주세요."
  ) : identity.demo ? (
    "상품·기간별 건수와 원문 확인 · 개인정보 입력 금지"
  ) : (
    "파일의 마지막 날짜 기준 · 규칙으로 집계 · 외부 전송 없음"
  );
  return (
    <div
      className={
        "nxRoom" + (full ? " nxWorking" : "") + (current ? " nxSplit" : "")
      }
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files[0]) read(e.dataTransfer.files[0]);
      }}
    >
      <input
        type="file"
        hidden
        ref={picker}
        accept=".csv,.xlsx"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) read(f);
        }}
      />
      <div className="nxTop">
        <div className="nxWord">
          <svg width="23" height="23" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M2 4h8l12 15V4h8v24h-8L10 13v15H2z" fill="currentColor" />
          </svg>
          NEXUS
        </div>
        <button className="nxSource" onClick={() => setModal("데이터 선택")}>
          <FileSpreadsheet />
          <span>{s.batch.name}</span>
          <ChevronDown />
        </button>
        <div className="nxGrow" />
        {full && (
          <button
            title="새 대화"
            disabled={!!waiting}
            aria-label="새 대화"
            onClick={() => {
              if (confirm("열려 있는 대화와 편집 중인 문서를 닫을까요?"))
                reset();
            }}
          >
            <Plus />
            <span>새 대화</span>
          </button>
        )}
        <button
          aria-label="대화 보관함"
          title="대화 보관함"
          disabled={!!waiting}
          onClick={() => setModal("대화 보관함")}
        >
          <History />
          <span>보관함{snapshots.length ? " " + snapshots.length : ""}</span>
        </button>
        <button
          aria-label="저장한 기준"
          title="저장한 기준"
          onClick={() => setModal("저장한 기준")}
        >
          <Library />
          <span>저장한 기준{rules.length ? " " + rules.length : ""}</span>
        </button>
        <button
          aria-label="업무 도구"
          className="nxTools"
          onClick={() => setModal("업무 도구")}
        >
          <LayoutGrid />
          <span>업무 도구</span>
        </button>
      </div>
      {identity.demo && (
        <div className="nxDemoNotice">
          <span>가상 데이터 체험판 · 탭을 닫기 전 문서를 내려받으세요.</span>
          <button onClick={() => setModal("테스트 안내")}>테스트 안내</button>
        </div>
      )}
      <div className="nxArea">
        {!full ? (
          <div className="nxLanding">
            <Ribbon />
            <h1>
              {agent
                ? "어떤 업무를 맡길까요?"
                : creative
                  ? "어떤 일을 함께 풀어볼까요?"
                  : "리뷰에서 무엇을 찾고 싶으세요?"}
            </h1>
            <p>
              {fmt(s.reviews.length)}건의 후기　·　{calc.last} 기준
              {s.batch.errors.length
                ? "　·　오류 " + s.batch.errors.length + "행 제외"
                : ""}
            </p>
            {composer}
            <div className="nxHint">{waitNotice || hint}</div>
            {agent && (
              <div className="nxStarts nxExamples">
                <div>한 번에 맡겨보기</div>
                {[
                  assignment,
                  "가장 자주 반복된 불만을 찾아 팀 보고서로 정리해 줘",
                  "안전 신호부터 조사하고 내부 검토 메모를 써 줘",
                ].map((q) => (
                  <button
                    key={q}
                    onClick={() => ask(q, undefined, "", false, true)}
                  >
                    <ListChecks />
                    <span>{q}</span>
                    <ArrowUpRight />
                  </button>
                ))}
              </div>
            )}
            {!creative && !agent && (
              <div className="nxStarts">
                <div>이 파일에서 시작하기</div>
                {alert && (
                  <button
                    className="nxUrgent"
                    onClick={() =>
                      ask(alert.product + " 안전 신호를 확인해 줘", {
                        ...blank,
                        product: alert.product,
                        topic: "안전 신호",
                      })
                    }
                  >
                    <i />
                    <span>
                      <b>안전 우선</b> {alert.product}　“
                      {alert.text.slice(0, 48)}
                      {alert.text.length > 48 ? "…" : ""}”
                    </span>
                    <ArrowUpRight />
                  </button>
                )}

                <button
                  className="nxPriority"
                  onClick={() => ask(firstQuestion)}
                >
                  <MessagesSquare />
                  {firstQuestion}
                  <ArrowUpRight />
                </button>
                <button className="coQuick" onClick={() => salesPage()}>
                  <FileSpreadsheet />
                  {identity.demo
                    ? "판매 실적 보기 · 광고비와 반품률 비교"
                    : "판매 실적 연결 · 광고비와 반품률 비교"}
                  <ArrowUpRight />
                </button>
                {signals.length > 0 && canRun && (
                  <button
                    className="nxSignal"
                    title="업무 맡기기에 요청문을 입력합니다. 전송 후 조사를 시작합니다."
                    onClick={() => {
                      switchMode("agent");
                      setText(assignment);
                    }}
                  >
                    <TrendingUp />
                    <span>
                      {signals[0].product}　{signals[0].topic}
                      <small>
                        직전 7일 {signals[0].then}건 → 최근 7일{" "}
                        {signals[0].count}건 · 비중 +
                        {signals[0].delta.toFixed(1)}%p
                      </small>
                    </span>
                    <b>조사 맡기기</b>
                    <ArrowUpRight />
                  </button>
                )}
                {(!signals.length || !canRun) && group && (
                  <button
                    onClick={() =>
                      ask(
                        group[0].product +
                          "의 " +
                          group[0].label +
                          " 원문을 보여줘",
                        {
                          ...blank,
                          product: group[0].product,
                          topic: group[0].label,
                        },
                      )
                    }
                  >
                    <Search />
                    <span>
                      {group[0].product}　{group[0].label} {group.length}건
                      살펴보기
                    </span>
                    <ArrowUpRight />
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="nxChat">
            <div className="nxStream" ref={stream} role="log">
              <div>
                {turns.map((t, i) => (
                  <div key={i} className="nxTurn">
                    <div className="nxQuestion">{t.question}</div>
                    <small>
                      {t.model
                        ? t.model + " · 생성 답변, 확인 필요"
                        : (t.agent ? "업무 조사　/　" : "NEXUS　/　") +
                          (t.summary ? title(t.scope) : "안내")}
                    </small>
                    <div className="nxAnswer">{t.message}</div>
                    {t.sales && (
                      <>
                        <ChannelChart report={t.sales} />
                        <small className="coSource">
                          실적 #{t.sales.active} · {t.sales.name} ·{" "}
                          {t.sales.now.lines}행 · {t.sales.span}{" "}
                          {salesRev !== undefined &&
                          t.sales.revision !== salesRev
                            ? " · 현재 연결과 다른 과거 결과"
                            : ""}
                        </small>
                        <small>
                          같은 기간의 리뷰를 따로 집계했습니다. 리뷰 필터는 주문
                          수와 반품률에 영향을 주지 않습니다.
                        </small>
                      </>
                    )}
                    {(t.sales || t.salesLink) && (
                      <button
                        className="coGo"
                        onClick={() => salesPage(t.scope.product, t.scope.days)}
                      >
                        {t.sales
                          ? salesRev !== undefined &&
                            salesRev !== t.sales.revision
                            ? "현재 연결된 실적 보기"
                            : "실적 원본 보기"
                          : "판매 실적 연결"}
                        <ArrowRight />
                      </button>
                    )}
                    {t.marketLink && (
                      <>
                        {t.observed && (
                          <small>
                            {new Date(t.observed).toLocaleString("ko-KR")} 관측
                          </small>
                        )}
                        {t.offers?.map((x) => (
                          <a
                            key={x.url}
                            className="coOffer"
                            rel="noreferrer"
                            target="_blank"
                            href={x.url}
                          >
                            {x.title} · {fmt(x.price)}원 · 100mL당 {fmt(x.unit)}
                            원 ↗
                          </a>
                        ))}
                        <button className="coGo" onClick={() => navigate(7)}>
                          시장 조사 열기
                          <ArrowRight />
                        </button>
                      </>
                    )}
                    {t.context && <small>{t.context}</small>}
                    {t.agent && (
                      <div className="nxTrace">
                        {t.agent.alerts.length > 0 && (
                          <button
                            className="nxDanger"
                            onClick={() => open(byId.get(t.agent!.alerts[0])!)}
                            disabled={!byId.has(t.agent.alerts[0])}
                          >
                            조사 범위에서 안전 표현 {t.agent.alerts.length}건 ·
                            첫 원문 확인
                            <ArrowUpRight />
                          </button>
                        )}
                        <details>
                          <summary>
                            <span className="nxPlanTime">
                              {t.agent.trace.length}단계 실행 기록 ·{" "}
                              {(t.agent.elapsed / 1000).toFixed(2)}초
                            </span>
                            {t.summary &&
                              " · " + t.agent.trace[0]?.detail.split(" · ")[0]}
                          </summary>
                          <ol>
                            {t.agent.trace.map((step, n) => (
                              <li key={n}>
                                <b>{step.tool}</b>
                                <span>{step.detail}</span>
                              </li>
                            ))}
                          </ol>
                        </details>
                      </div>
                    )}
                    {!t.summary &&
                      identity.role !== "viewer" &&
                      !identity.demo &&
                      t.message.includes("자유 대화") && (
                        <button
                          className="nxRetry"
                          onClick={() => {
                            switchMode("chat");
                            setText(t.question);
                            input.current?.focus();
                          }}
                        >
                          자유 대화로 이어가기
                          <ArrowRight />
                        </button>
                      )}
                    {t.summary && (
                      <>
                        {!t.model && (
                          <Compare turn={t} pick={(v) => panel(i, v)} />
                        )}
                        {t.clues && t.count > 0 && (
                          <section className="nxClues">
                            <b>
                              {t.scope.topic === bothTopic
                                ? "포장과 배송 지연을 함께 언급한 원문"
                                : t.scope.broad
                                  ? "주 분류 " +
                                    (t.count - t.extra.length) +
                                    "건 + 추가 후보 " +
                                    t.extra.length +
                                    "건"
                                  : "주 분류가 포장 파손인 리뷰"}
                            </b>
                            <small>
                              {Object.entries(t.clues)
                                .map(([k, n]) => k + " " + n + "건")
                                .join(" · ")}
                            </small>
                            <small>
                              같은 글에 여러 표현이 있을 수 있습니다. 전체
                              주문의 파손률은 알 수 없습니다.
                            </small>
                            {t.scope.topic === bothTopic ? (
                              <button
                                onClick={() =>
                                  ask(
                                    "포장 관련 표현 전체 보기",
                                    {
                                      ...t.scope,
                                      topic: "포장 파손",
                                      broad: true,
                                      docs: [],
                                    },
                                    "현재",
                                  )
                                }
                              >
                                포장 관련 표현 전체 보기
                              </button>
                            ) : (
                              <button
                                className="nxBoth"
                                onClick={() =>
                                  ask(
                                    "배송 지연과 포장 둘 다 언급한 글만",
                                    {
                                      ...t.scope,
                                      topic: bothTopic,
                                      broad: false,
                                      docs: [],
                                    },
                                    "현재",
                                  )
                                }
                              >
                                포장 + 배송 지연 둘 다 보기
                              </button>
                            )}
                          </section>
                        )}
                        {t.tasks.map((k) => (
                          <button
                            className="nxTask"
                            key={k.topic + k.product}
                            onClick={() =>
                              ask(k.product + " · " + k.topic, {
                                ...t.scope,
                                topic: k.topic,
                                product: k.product,
                                docs: [],
                              })
                            }
                          >
                            <span>
                              <b>
                                {k.product}　{k.topic} {k.count}건
                              </b>
                              <small>{k.detail}</small>
                            </span>
                            <ChevronRight />
                          </button>
                        ))}
                        <div className="nxActions">
                          <button onClick={() => panel(i, "현재")}>
                            <PanelRight />
                            원문 {t.count}
                          </button>
                          {!!t.documents.length && (
                            <button onClick={() => panel(i, "문서")}>
                              <FileText />
                              문서 {t.documents.length}
                            </button>
                          )}
                          <button onClick={() => filterFor(t.scope)}>
                            <SlidersHorizontal />
                            조건 수정
                          </button>
                          {!t.model && !t.sales && (
                            <button onClick={() => save(t.scope)}>
                              <Bookmark />
                              기준 저장
                            </button>
                          )}
                        </div>
                        {t.rev !== rev && (
                          <button
                            className="nxStale"
                            onClick={() => ask("최신 검토 반영", t.scope)}
                          >
                            <RotateCcw />
                            분류가 변경됐어요. 다시 계산
                          </button>
                        )}
                      </>
                    )}
                  </div>
                ))}
                {waitNotice}
              </div>
            </div>
            <div className="nxDock">
              {last?.sales && !creative && (
                <div className="nxShortcuts">
                  {[7, 14, 30]
                    .filter((d) => d !== last.scope.days)
                    .map((d) => (
                      <button
                        key={d}
                        onClick={() =>
                          ask(
                            "최근 " + d + "일은?",
                            undefined,
                            "",
                            false,
                            agent,
                          )
                        }
                      >
                        최근 {d}일 비교
                      </button>
                    ))}
                  <button
                    onClick={() =>
                      ask("시장 조사", undefined, "", false, agent)
                    }
                  >
                    시장 가격 확인
                  </button>
                </div>
              )}
              {agent && !last?.sales && (
                <div className="nxShortcuts">
                  <button
                    onClick={() => {
                      setText(
                        "전체 상품에서 급증한 불만을 찾아 담당 팀별 초안을 만들어 줘",
                      );
                      input.current?.focus();
                    }}
                  >
                    전체 상품 다시 조사
                  </button>
                  <button onClick={() => switchMode("analysis")}>
                    근거 더 살펴보기
                  </button>
                  <button onClick={() => setModal("대화 보관함")}>
                    <Save />
                    대화 저장
                  </button>
                </div>
              )}
              {!agent && !creative && last?.summary && !last.sales && (
                <div className="nxShortcuts">
                  {scope.topic === "포장 파손" && !scope.broad && (
                    <button
                      onClick={() => ask("배송과 섞인 포장 언급도 포함해 줘")}
                    >
                      복합 언급 포함
                    </button>
                  )}
                  <button
                    onClick={() =>
                      ask("물류팀 요청서와 마케팅팀 보류 사유를 각각 써 줘")
                    }
                  >
                    물류 · 마케팅 문서
                  </button>
                  <button
                    onClick={() => ask("그럼 광고 때문에 반품이 늘어난 거야?")}
                  >
                    광고 영향은?
                  </button>
                </div>
              )}
              {composer}
              <div className="nxHint">{hint}</div>
            </div>
          </div>
        )}
        {current && (
          <div className="nxNotebook" key={selected}>
            <div className="nxLine">
              <strong>{current.scope.product || "전체 상품"}</strong>
              <button aria-label="근거 닫기" onClick={() => select(-1)}>
                <X />
              </button>
            </div>
            {current.rev !== rev && (
              <button onClick={() => ask("최신 검토 반영", current.scope)}>
                검토가 바뀌었습니다. 다시 계산
              </button>
            )}
            <small>{current.summary}</small>
            <div className="nxTabs">
              {[
                "현재",
                ...(current.prevSpan ? ["직전"] : []),
                ...(current.scope.exclude.length ? ["제외"] : []),
                ...(current.documents.length ? ["문서"] : []),
              ].map((x) => (
                <button
                  key={x}
                  aria-pressed={tab === x}
                  onClick={() => show(x)}
                >
                  {x === "현재"
                    ? "원문 " + current.count
                    : x === "직전"
                      ? "직전 " + current.then
                      : x}
                </button>
              ))}
            </div>
            {tab === "문서" ? (
              <div className="nxDocs">
                <small>
                  {identity.demo
                    ? "초안은 자동 저장되지 않습니다. 보관함에 저장해도 이 탭을 닫으면 사라집니다. 계속 보려면 내려받으세요."
                    : "초안은 자동 저장되지 않습니다. 새 대화나 새로고침 전에 저장하세요."}{" "}
                  승인·발송은 하지 않습니다.
                </small>
                <button
                  className="nxKeep"
                  onClick={() => setModal("대화 보관함")}
                >
                  <Save />
                  문서 {current.documents.length}개와 대화 함께 보관
                </button>
                {current.documents.map((d, i) => (
                  <div key={d.title}>
                    <div className="nxLine">
                      <b>{d.title}</b>
                      <div>
                        <button
                          title="초안 복사"
                          onClick={() =>
                            navigator.clipboard
                              ?.writeText(memo(d))
                              .then(() => msg("근거와 초안을 복사했어요."))
                              .catch(() => msg("클립보드 접근을 확인하세요."))
                          }
                        >
                          <Copy />
                        </button>
                        <button
                          title="텍스트 내려받기"
                          onClick={() => download(d)}
                        >
                          <Download />
                        </button>
                      </div>
                    </div>
                    <textarea
                      aria-label={d.title}
                      rows={7}
                      value={d.body}
                      onChange={(e) => editDoc(i, e.target.value)}
                    />
                    {d.references?.length ? (
                      <div className="nxRefs">
                        근거 예시{" "}
                        {d.references.map((id) => {
                          const r = byId.get(id);
                          return (
                            r && (
                              <button key={id} onClick={() => open(r)}>
                                {r.rid}
                                <ArrowUpRight />
                              </button>
                            )
                          );
                        })}
                      </div>
                    ) : (
                      <small>{d.source}</small>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <>
                <input
                  placeholder="ID, 상품, 원문 검색"
                  aria-label="원문 검색"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                />
                <label className="nxBundle">
                  <input
                    type="checkbox"
                    checked={grouped}
                    onChange={(e) => {
                      groupText(e.target.checked);
                      more(24);
                    }}
                  />{" "}
                  같은 문장 묶기{" "}
                  {grouped &&
                    " · " + shown.length + "건 / " + visible.length + "개 문장"}
                </label>
                <div className="nxEvidence">
                  {!shown.length && <p>조건에 맞는 원문이 없습니다.</p>}
                  {visible.slice(0, limit).map((r) => (
                    <div key={r.id}>
                      <small>
                        {r.rid}　{r.dt}　{r.stars}점　{r.label}
                        {extras.has(r.id) && <b>　추가 후보</b>}
                        {!!r.danger && <b>　안전 관련 표현 · 먼저 확인</b>}
                        {r.reason?.includes("별점 충돌") && (
                          <b>　별점과 본문 확인</b>
                        )}
                      </small>
                      <button onClick={() => open(r)}>
                        {r.text}
                        <ArrowUpRight />
                      </button>
                      {grouped && (
                        <details className="nxGrouped">
                          <summary>
                            동일 문장 {repeated.get(r.text)!.length}건 · 원문별
                            확인
                          </summary>
                          {repeated.get(r.text)!.map((item) => (
                            <button key={item.id} onClick={() => open(item)}>
                              {item.rid} · {item.product} · {item.stars}점
                            </button>
                          ))}
                        </details>
                      )}
                      <div className="nxLine">
                        <small>{r.product}</small>
                        <button
                          onClick={() =>
                            ask(
                              r.rid + (tab === "제외" ? " 다시 포함" : " 제외"),
                              {
                                ...current.scope,
                                exclude:
                                  tab === "제외"
                                    ? current.scope.exclude.filter(
                                        (x) => x !== r.id,
                                      )
                                    : [...current.scope.exclude, r.id],
                              },
                              tab === "직전" ? "직전" : "현재",
                            )
                          }
                        >
                          {grouped && r.rid + " "}
                          {tab === "제외" ? (
                            <>
                              <Undo2 />
                              복원
                            </>
                          ) : (
                            "집계 제외"
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                  {limit < visible.length && (
                    <button onClick={() => more(limit + 30)}>
                      더 보기 · {visible.length - limit}건
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {modal && (
        <Dialog key={modal} name={modal} close={close}>
          {problem && <p role="alert">{problem}</p>}
          {modal === "증가 기준" && (
            <>
              <p>
                최근 기간과 직전 기간에 각각 상품 후기 20건 이상, 최근에 같은 주
                분류가 3건 이상일 때 비중 변화를 살핍니다. 첫 화면은 7일을
                기준으로 합니다.
              </p>
              <label>
                비중 상승
                <select
                  value={previewLimit}
                  onChange={(e) => preview(+e.target.value)}
                >
                  {[1, 3, 5, 10, 15, 20, 25, 30].map((x) => (
                    <option key={x} value={x}>
                      +{x}%p 이상
                    </option>
                  ))}
                </select>
              </label>
              <small>
                이 브라우저의 현재 계정에서 다음 파일을 열어도 적용됩니다.
              </small>
              <button
                className="nxGo"
                onClick={() => {
                  try {
                    browserStorage().setItem(
                      key + ".growth",
                      JSON.stringify(previewLimit),
                    );
                    setThreshold(previewLimit);
                    close();
                  } catch {
                    setProblem("브라우저 저장 공간을 확인해 주세요.");
                  }
                }}
              >
                기준 적용
              </button>
            </>
          )}
          {modal === "대화 보관함" && (
            <>
              <p>{s.batch.name} · 이 파일의 대화</p>
              <small>
                {identity.demo
                  ? "저장한 질문·응답과 문서는 현재 탭에서만 유지됩니다."
                  : "저장한 질문·응답과 편집된 문서가 이 브라우저에 남습니다."}
                공용 기기에서는 주의하세요. 원문을 다시 검토하면 과거 결과에는
                변경 표시가 붙습니다.
              </small>
              {full && (
                <button
                  className="nxGo nxSaveChat"
                  disabled={snapshots.length >= 10}
                  onClick={() => {
                    if (remember([{ time: Date.now(), turns }, ...snapshots])) {
                      close();
                      msg("이 대화를 보관했어요.");
                    }
                  }}
                >
                  <Save />
                  {snapshots.length >= 10
                    ? "저장된 대화 10개 중 하나를 삭제하세요"
                    : "현재 대화 저장"}
                </button>
              )}
              {!snapshots.length && <p>아직 보관한 대화가 없습니다.</p>}
              {snapshots.map((item, i) => (
                <div className="nxLine nxSaved" key={item.time}>
                  <button
                    className="nxResume"
                    onClick={() => {
                      if (
                        full &&
                        !confirm("현재 작업을 닫고 저장한 대화를 열까요?")
                      )
                        return;
                      setTurns(item.turns);
                      setText("");
                      setAgent(false);
                      mode(false);
                      select(-1);
                      close();
                      const pos = item.turns.findLastIndex((t) => t.summary);
                      if (pos >= 0 && window.innerWidth >= 1040)
                        panel(
                          pos,
                          item.turns[pos].documents.length ? "문서" : "현재",
                        );
                    }}
                  >
                    <span>
                      {item.turns[0].question.slice(0, 60)}
                      <small>
                        {new Date(item.time).toLocaleString("ko-KR")} · 질문{" "}
                        {item.turns.length}개
                      </small>
                    </span>
                  </button>
                  <button
                    aria-label="보관한 대화 삭제"
                    onClick={() => {
                      if (confirm("이 대화를 보관함에서 삭제할까요?"))
                        remember(snapshots.filter((_, j) => i !== j));
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            </>
          )}
          {modal === "테스트 안내" && (
            <div className="nxDemoGuide">
              <p>
                생활용품 쇼핑몰 운영 담당자라고 생각하고 아래 세 가지를 해
                보세요. 약 15분이 걸립니다.
              </p>
              <ol>
                <li>
                  최근 리뷰에서 급히 확인할 상품과 이유를 찾아 원문을 열어
                  보세요.
                </li>
                <li>
                  최근 7일 텀블러 포장 파손 리뷰를 찾고, 다른 문제와 함께 포장
                  불만을 언급한 글까지 포함하면 몇 건인지 확인해 보세요.
                </li>
                <li>
                  같은 근거로 물류팀에 보낼 요청서와 마케팅팀이 피해야 할 표현을
                  각각 작성해 보세요.
                </li>
              </ol>
              <p>
                막혔던 곳, 믿기 어려웠던 결과, 바꾸고 싶은 점을 초대한 분에게
                알려 주세요. 피드백은 자동으로 전송되지 않습니다.
              </p>
              <small>
                가상 자료로 규칙 기반 조사와 초안 작성을 체험합니다. 질문은
                서버에서 처리합니다. 개인정보는 입력하지 마세요. 같은 브라우저의
                탭은 작업을 공유합니다. 1시간 미사용 또는 서버 재시작 시 변경
                내용이 초기화될 수 있습니다. 업로드, 모델 호출, 승인, 외부
                발송은 사용할 수 없습니다.
              </small>
              <button className="nxGo" onClick={close}>
                체험으로 돌아가기
              </button>
            </div>
          )}
          {modal === "업무 도구" && (
            <>
              {pages.map((p, i) => (
                <button
                  className="nxRow"
                  key={i}
                  onClick={() => {
                    close();
                    navigate(i);
                  }}
                >
                  {p}
                  <ArrowRight />
                </button>
              ))}
              {identity.team && (
                <button
                  className="nxRow"
                  onClick={async () => {
                    await api("logout", {});
                    location.reload();
                  }}
                >
                  {identity.user} 로그아웃
                </button>
              )}
            </>
          )}
          {modal === "데이터 선택" && (
            <>
              {admin && (
                <button
                  className="nxRow"
                  onClick={() => picker.current?.click()}
                >
                  <Paperclip />새 CSV · XLSX 불러오기
                </button>
              )}
              {s.batches.map((b) => (
                <button
                  key={b.id}
                  className="nxRow"
                  onClick={() => changeBatch(b.id)}
                >
                  {b.name}
                  {b.id === s.batch.id && <Check />}
                </button>
              ))}
            </>
          )}
          {modal === "리뷰 열 연결" && file && (
            <>
              <p>
                {file.name} · 첫 시트의 열을 확인하세요. 유효한 행을 새 데이터로
                저장합니다. 현재 대화는 닫힙니다.
              </p>
              {fields.map((f, i) => (
                <label key={i}>
                  {f}
                  <select
                    value={mapping[i]}
                    onChange={(e) =>
                      map(
                        mapping.map((v, j) => (j === i ? +e.target.value : v)),
                      )
                    }
                  >
                    <option value={-1}>열 선택</option>
                    {columns.map((c, j) => (
                      <option key={j} value={j}>
                        {j + 1} · {c}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <small>
                날짜는 연·월·일 순서, 별점은 1~5입니다. 업로드 전 개인정보를
                제거하세요. 5MB · 5,000행까지
              </small>
              <button
                className="nxGo"
                disabled={
                  !!waiting ||
                  mapping.includes(-1) ||
                  new Set(mapping).size !== 5
                }
                onClick={() =>
                  busy("파일 읽는 중…", async () => {
                    const id = await api(
                      "import?name=" +
                        encodeURIComponent(file.name) +
                        "&mapping=" +
                        mapping.join(","),
                      file,
                    );
                    const data = await load(id);
                    msg(
                      fmt(data.reviews.length) +
                        "건 불러옴 · 오류 " +
                        data.batch.errors.length +
                        "행 제외",
                    );
                  })
                }
              >
                데이터 불러오기
                <ArrowRight />
              </button>
            </>
          )}
          {modal === "기준 저장" && (
            <>
              <p>
                {title(filter)}　{filter.docs.join(", ")}
              </p>
              <label>
                이름
                <input
                  value={ruleName}
                  maxLength={140}
                  onChange={(e) => name(e.target.value)}
                />
              </label>
              <label>
                적용 이유
                <input
                  value={reason}
                  maxLength={180}
                  placeholder="예) 포장과 배송이 함께 언급된 사례 확인"
                  onChange={(e) => note(e.target.value)}
                />
              </label>
              <small>
                이 브라우저에 조건과 출력 형식을 저장합니다. 원문과 편집한
                문서는 저장하지 않습니다.
              </small>
              <button
                className="nxGo"
                disabled={!ruleName.trim()}
                onClick={() => {
                  if (
                    saveRules([
                      {
                        name: ruleName.trim(),
                        scope: filter,
                        batch: s.batch.id,
                        reason,
                      },
                      ...rules,
                    ])
                  ) {
                    close();
                    msg("저장한 기준에서 다시 실행할 수 있어요.");
                  }
                }}
              >
                이 기준 저장
              </button>
            </>
          )}
          {modal === "저장한 기준" && (
            <>
              {!rules.length && (
                <p>
                  분석 결과에서 ‘기준 저장’을 누르면 여기에서 다시 쓸 수 있어요.
                </p>
              )}
              {rules.map((r, i) => (
                <div className="nxLine nxSaved" key={i}>
                  <button
                    onClick={() =>
                      filterFor(
                        {
                          ...r.scope,
                          exclude:
                            r.batch === s.batch.id ? r.scope.exclude : [],
                        },
                        r,
                      )
                    }
                  >
                    <span>
                      {r.name}
                      <small>
                        {title(r.scope)}　{r.reason}
                      </small>
                    </span>
                  </button>
                  <button
                    aria-label="기준 삭제"
                    onClick={() => saveRules(rules.filter((_, j) => i !== j))}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            </>
          )}
          {modal === "분석 조건" && (
            <>
              {replaying && (
                <p>
                  {reason}　다른 파일에서는 개별 원문 제외를 적용하지 않습니다.
                  상품과 기간을 다시 확인하세요.
                </p>
              )}
              <label>
                상품
                <select
                  value={filter.product}
                  onChange={(e) =>
                    setFilter({ ...filter, product: e.target.value })
                  }
                >
                  <option value="">전체 상품</option>
                  {invalid && (
                    <option value={filter.product}>
                      일치 없음 · {filter.product}
                    </option>
                  )}
                  {products.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label>
                주제
                <select
                  value={filter.topic}
                  onChange={(e) =>
                    setFilter({ ...filter, topic: e.target.value })
                  }
                >
                  {[
                    "전체 리뷰",
                    "불만",
                    "안전 신호",
                    "검토 대기",
                    bothTopic,
                    ...s.labels,
                  ].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label>
                기간
                <select
                  value={filter.days}
                  onChange={(e) =>
                    setFilter({ ...filter, days: +e.target.value })
                  }
                >
                  {[...new Set([1, 3, 7, 14, 30, 0, filter.days])].map((n) => (
                    <option key={n} value={n}>
                      {n ? "최근 " + n + "일" : "전체 기간"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                별점
                <select
                  value={filter.stars}
                  onChange={(e) =>
                    setFilter({ ...filter, stars: +e.target.value })
                  }
                >
                  {[0, 1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n ? n + "점 이하" : "전체 별점"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                원문 검색
                <input
                  value={filter.keyword}
                  maxLength={60}
                  placeholder="포함할 단어"
                  onChange={(e) =>
                    setFilter({ ...filter, keyword: e.target.value })
                  }
                />
              </label>
              {s.labels.slice(0, 6).includes(filter.topic) && (
                <label className="nxCheck">
                  <input
                    type="checkbox"
                    checked={filter.broad}
                    onChange={(e) =>
                      setFilter({ ...filter, broad: e.target.checked })
                    }
                  />
                  주 분류 외 관련 표현도 포함
                </label>
              )}
              {!!filter.exclude.length && (
                <button onClick={() => setFilter({ ...filter, exclude: [] })}>
                  제외한 원문 {filter.exclude.length}건 모두 복원
                </button>
              )}
              <p>함께 만들 문서</p>
              <div className="nxForms">
                {forms.map((f) => (
                  <button
                    key={f}
                    aria-pressed={filter.docs.includes(f)}
                    onClick={() =>
                      setFilter({
                        ...filter,
                        docs: filter.docs.includes(f)
                          ? filter.docs.filter((x) => x !== f)
                          : [...filter.docs, f],
                      })
                    }
                  >
                    {f}
                  </button>
                ))}
              </div>
              <button
                className="nxGo"
                disabled={invalid || !!waiting}
                onClick={() =>
                  ask(
                    replaying
                      ? "저장한 기준으로 다시 분석"
                      : "선택한 조건으로 분석",
                    filter,
                  )
                }
              >
                분석하기
                <ArrowRight />
              </button>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
