import React, { useState, useEffect, useRef } from "react";
import {
  ArrowRight,
  ExternalLink,
  FileDown,
  Upload,
  Search,
  Plus,
  Trash2,
} from "lucide-react";
import { api } from "./extensions";
import { fmt, Review } from "./analytics";
import "./commerce.css";

type Totals = {
  orders: number;
  returns: number;
  gross: number;
  refund: number;
  net: number;
  spend: number;
  rate: number | null;
  roas: number | null;
  paidNet: number;
  lines: number;
  days: number;
};
type Pair = {
  now: Totals;
  before: Totals;
  delta: number | null;
  complete: boolean;
};
type Line = {
  day: string;
  sku: string;
  product: string;
  source: string;
  campaign: string;
  line: number;
  orders: number;
  returns: number;
  gross: number;
  refund: number;
  spend: number;
};
export type Report = Pair & {
  active: number;
  revision: number;
  name: string;
  span: string;
  prior: string;
  days: number;
  rows: Line[];
  channels: (Pair & { name: string })[];
  skus: string[];
  product: string;
  products: string[];
};
type Linked = {
  active: number | null;
  sample: boolean;
  revision: number;
  files: { id: number; name: string; created: string }[];
  report: Report | null;
  end: string;
};
type Preview = {
  name: string;
  count: number;
  products: number;
  start: string;
  end: string;
  ignored: number;
};
type Props = {
  batch: number;
  admin: boolean;
  reviews: Review[];
  initial: { product: string; days: number };
  investigate: (p: string, d: number) => void;
};
const pct = (n: number | null) => (n === null ? "—" : n.toFixed(1) + "%");
const gap = (n: number | null) =>
  n === null ? "비교 보류" : (n > 0 ? "+" : "") + n.toFixed(1) + "%p";
const won = (n: number) => fmt(n) + "원";

export function ChannelChart({ report: r }: { report: Report }) {
  const ceiling = Math.max(
    1,
    ...r.channels.flatMap((x) => [x.now.rate || 0, x.before.rate || 0]),
  );
  return (
    <div className="coChart">
      <div className="coLine">
        <b>유입별 반품률</b>
        <small>
          최근 {r.days}일 / 직전 {r.days}일
        </small>
      </div>
      {r.channels.map((c) => (
        <div className="coSegment" key={c.name}>
          <b>{c.name}</b>
          <div>
            {[c.now, c.before].map((n, i) => (
              <div className="coBar" key={i} title={i ? r.prior : r.span}>
                <span>{i ? "직전" : "현재"}</span>
                <div>
                  <i style={{ width: (100 * (n.rate || 0)) / ceiling + "%" }} />
                </div>
                <strong>{pct(n.rate)}</strong>
                <span>
                  {n.lines
                    ? fmt(n.returns) + " / " + fmt(n.orders)
                    : "자료 없음"}
                </span>
              </div>
            ))}
          </div>
          <b>{gap(c.delta)}</b>
        </div>
      ))}
      <small>
        반품 건수 / 주문 건수 · 주문일 기준 · 누락된 날짜나 캠페인이 있으면 증감
        비교를 보류합니다.
      </small>
    </div>
  );
}
export function Performance({
  batch,
  admin,
  reviews,
  initial,
  investigate,
}: Props) {
  const [product, setProduct] = useState(initial.product),
    [days, setDays] = useState(initial.days);
  const [data, set] = useState<Linked>(),
    [tick, refresh] = useState(0),
    [error, fail] = useState(""),
    [pending, wait] = useState(false);
  const [proposal, propose] = useState<{
    file?: File;
    preview: Preview;
    rev: number;
  }>();
  const [limit, more] = useState(20);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    set(undefined);
    more(20);
    api(
      "performance/" +
        batch +
        "?days=" +
        days +
        "&product=" +
        encodeURIComponent(product),
    )
      .then((r) => {
        if (live) set(r);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [batch, days, product, tick]);
  const r = data?.report;
  async function action(work: () => Promise<void>) {
    if (pending) return;
    wait(true);
    fail("");
    try {
      await work();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function upload(file?: File, verify = true) {
    if (!data) return;
    if (file && file.size > 5000000) return fail("5MB 이하 파일을 선택하세요.");
    const rev = verify ? data.revision : proposal!.rev;
    action(async () => {
      const preview = await api(
        "performance/" +
          batch +
          "?revision=" +
          rev +
          "&preview=" +
          verify +
          (file ? "&name=" + encodeURIComponent(file.name) : "&demo=true"),
        file || {},
      );
      if (verify) propose({ file, preview, rev });
      else {
        propose(undefined);
        setProduct("");
        refresh((n) => n + 1);
      }
    });
  }
  function choose(active: number | null) {
    if (!data) return;
    action(async () => {
      await api("performance/" + batch + "/select", {
        active,
        revision: data.revision,
      });
      propose(undefined);
      setProduct("");
      refresh((n) => n + 1);
    });
  }
  const products = r?.products || [];
  const related = r
    ? reviews.filter(
        (v) =>
          (product ? v.product === product : products.includes(v.product)) &&
          v.dt >= r.span.slice(0, 10) &&
          v.dt <= r.span.slice(-10),
      )
    : [];
  return (
    <div className="coPage">
      <div className="coLine coFile">
        <div>
          <strong>
            {r ? "#" + r.active + "　" + r.name : "실적 파일 연결"}
          </strong>
          <small>
            {data
              ? "리뷰 기준일 " + data.end + " · 주문일 기준 · 원화"
              : "불러오는 중…"}
          </small>
        </div>
        <div className="row">
          <a href="/api/performance-sample" className="button">
            <FileDown />
            예제 CSV
          </a>
          {admin && (
            <>
              <input
                ref={input}
                hidden
                type="file"
                accept=".csv,.xlsx"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) upload(file);
                }}
              />
              {data?.sample && !r && (
                <button
                  className="coDemo"
                  disabled={pending}
                  onClick={() => upload()}
                >
                  가상 실적 미리보기
                </button>
              )}
              <button
                className="primary"
                disabled={pending || !data}
                onClick={() => input.current?.click()}
              >
                <Upload />
                실적 불러오기
              </button>
            </>
          )}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {proposal && (
        <div className="coPreview">
          <b>{proposal.preview.name}</b>
          <p>
            상품 {proposal.preview.products}개 · {fmt(proposal.preview.count)}행
            · {proposal.preview.start} ~ {proposal.preview.end}
          </p>
          <p>
            리뷰 기준일 이후 {proposal.preview.ignored}행은 집계에서 제외됩니다.
            현재 파일과 이전 버전은 이 서버에 남고 연결한 실적은 팀에
            공유됩니다.
          </p>
          <div className="row">
            <button disabled={pending} onClick={() => propose(undefined)}>
              취소
            </button>
            <button
              className="coConfirm primary"
              disabled={pending}
              onClick={() => upload(proposal.file, false)}
            >
              이 리뷰에 연결
            </button>
          </div>
        </div>
      )}
      {data && admin && !!data.files.length && (
        <details>
          <summary>연결 이력과 이전 버전</summary>
          {data.files.map((f) => (
            <div key={f.id} className="coLine">
              <span>
                #{f.id}　{f.name}　{f.created} UTC
              </span>
              <button
                disabled={pending}
                onClick={() => choose(f.id === data.active ? null : f.id)}
              >
                {f.id === data.active ? "연결 해제" : "이 버전 사용"}
              </button>
            </div>
          ))}
        </details>
      )}
      <details open={data && !r}>
        <summary>입력 형식 및 계산 기준</summary>
        <p>
          CSV 또는 XLSX 첫 시트 · 5MB · 최대 5,000행 · 첫 줄의 열 이름을 예제와
          맞추세요. 열 순서는 자유입니다. 주민번호나 주문자 정보는 넣지 마세요.
        </p>
        <p>
          날짜 / SKU / 상품명 / 유입 / 캠페인 / 주문수 / 반품수 / 매출 / 환불액
          / 광고비
        </p>
        <p>
          상품명은 리뷰와 같아야 합니다. 한 상품에 하나의 SKU를 연결하세요.
          유입은 ‘광고’ 또는 ‘일반’입니다. 일반 유입의 캠페인은 비우고 광고비는
          0으로 입력하세요. 각 날짜·SKU·유입·캠페인마다 한 줄씩 작성하세요.
          실적이 없는 날은 0을 입력하세요.
        </p>
        <p>
          같은 주문일에 발생한 주문과 그 주문의 누적 반품·환불을 한 행에
          입력하세요. 반품률은 반품 주문 수 ÷ 주문 수, 순매출은 매출에서
          환불액을 뺀 금액입니다. 환불 반영 ROAS는 광고 유입 순매출 ÷ 광고비 ×
          100입니다. 광고비나 주문이 0이면 해당 비율은 표시하지 않습니다.
        </p>
      </details>
      {r && (
        <>
          <div className="coLine coFilters">
            <div className="row">
              <select
                aria-label="실적 상품"
                value={product}
                onChange={(e) => setProduct(e.target.value)}
              >
                <option value="">연결 상품 전체 · {products.length}개</option>
                {product && !products.includes(product) && (
                  <option value={product}>{product} · 연결 없음</option>
                )}
                {products.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              <select
                value={days}
                aria-label="실적 기간"
                onChange={(e) => setDays(+e.target.value)}
              >
                {[7, 14, 30].map((n) => (
                  <option key={n} value={n}>
                    최근 {n}일
                  </option>
                ))}
              </select>
            </div>
            <small>
              {r.span}　/　직전 {r.prior}
            </small>
          </div>
          {!r.now.lines ? (
            <p>이 상품과 기간에 연결한 자료가 없습니다.</p>
          ) : (
            <>
              <div className="coColumns">
                <div>
                  <ChannelChart report={r} />
                  <p className="coNote">
                    같은 기간 리뷰 {fmt(related.length)}건 중 주 분류가 불만인
                    리뷰는{" "}
                    {fmt(related.filter((x) => x.label !== "일반").length)}
                    건입니다. 리뷰와 주문은 상품·기간 단위로 비교합니다. 개별
                    고객이나 광고의 영향은 확인할 수 없습니다.
                  </p>
                  <button
                    className="primary coAsk"
                    onClick={() => investigate(product, days)}
                  >
                    에이전트에 비교 맡기기
                    <ArrowRight />
                  </button>
                </div>
                <div>
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>실적</th>
                          <th>현재</th>
                          <th>직전</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(
                          [
                            ["주문", "orders"],
                            ["반품", "returns"],
                            ["반품률", "rate"],
                            ["매출", "gross"],
                            ["환불액", "refund"],
                            ["순매출", "net"],
                            ["광고비", "spend"],
                            ["광고 순매출", "paidNet"],
                            ["광고 ROAS", "roas"],
                          ] as const
                        ).map(([label, k]) => (
                          <tr key={k}>
                            <td>{label}</td>
                            {[r.now, r.before].map((m, i) => (
                              <td key={i}>
                                {!m.lines
                                  ? "—"
                                  : k === "rate" || k === "roas"
                                    ? pct(m[k])
                                    : k === "orders" || k === "returns"
                                      ? fmt(m[k]) + "건"
                                      : won(m[k])}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!r.complete && (
                    <small>
                      일부 날짜나 캠페인이 빠져 있습니다. 기록된 행의 합계만
                      표시합니다.
                    </small>
                  )}
                </div>
              </div>
            </>
          )}
          <details>
            <summary>
              계산에 사용한 원본 {fmt(r.rows.length)}행 · 실적 #{r.active}
            </summary>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "행",
                      "날짜",
                      "SKU",
                      "상품명",
                      "유입",
                      "캠페인",
                      "주문",
                      "반품",
                      "매출",
                      "환불액",
                      "광고비",
                    ].map((n) => (
                      <th key={n}>{n}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {r.rows.slice(0, limit).map((v) => (
                    <tr key={v.line}>
                      {[
                        v.line,
                        v.day,
                        v.sku,
                        v.product,
                        v.source,
                        v.campaign || "—",
                        v.orders,
                        v.returns,
                        v.gross,
                        v.refund,
                        v.spend,
                      ].map((n, i) => (
                        <td key={i}>{n}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {r.rows.length > limit && (
              <button onClick={() => more(limit + 50)}>50행 더 보기</button>
            )}
          </details>
        </>
      )}
    </div>
  );
}

type Sources = { urls: string[]; revision: number; naver: boolean };
type SearchResult = {
  query: string;
  at: string;
  items: { title: string; price: number; url: string; shop: string }[];
};
export function Research({ admin }: { admin: boolean }) {
  const [config, set] = useState<Sources>(),
    [urls, write] = useState<string[]>([]),
    [query, type] = useState(""),
    [results, show] = useState<SearchResult>();
  const [message, msg] = useState(""),
    [waiting, wait] = useState(false);
  useEffect(() => {
    api("market/sources")
      .then((c) => {
        set(c);
        write(c.urls);
      })
      .catch((e) => msg(e.message));
  }, []);
  async function run(fn: () => Promise<void>) {
    wait(true);
    msg("");
    try {
      await fn();
    } catch (e) {
      msg((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="coPage coResearch">
      <details className="coWatch">
        <summary>추적 상품 관리 · {config?.urls.length ?? 0}개</summary>
        <p>
          IKEA 코리아 상품 상세 주소를 최대 10개까지 저장하세요. 제목에 mL, cL,
          L 용량이 있고 원화 가격이 공개된 상품을 지원합니다. 목록 저장 후 위의
          ‘지금 조회’를 누르면 새 관측값을 가져옵니다.
        </p>
        {urls.map((url, i) => (
          <div className="coLine" key={i}>
            <input
              aria-label={"상품 주소 " + (i + 1)}
              readOnly={!admin}
              value={url}
              onChange={(e) =>
                write(urls.map((v, j) => (i === j ? e.target.value : v)))
              }
            />
            {admin && (
              <button
                aria-label="목록에서 제외"
                onClick={() => write(urls.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </button>
            )}
          </div>
        ))}
        {admin && (
          <div className="row">
            <button
              disabled={urls.length >= 10}
              onClick={() => write([...urls, ""])}
            >
              <Plus />
              상품 추가
            </button>
            <button
              disabled={
                urls.length >= 10 || urls.some((x) => x.includes("40513531"))
              }
              onClick={() =>
                write([
                  ...urls,
                  "https://www.ikea.com/kr/ko/p/enkelsparig-water-bottle-stainless-steel-yellow-40513531/",
                ])
              }
            >
              300mL 물병 예시 추가
            </button>
            <button
              disabled={waiting || !config || !urls.length}
              className="primary"
              onClick={() =>
                run(async () => {
                  const r = await api("market/sources", {
                    revision: config!.revision,
                    urls,
                  });
                  set(r);
                  write(r.urls);
                  msg("목록을 저장했습니다. ‘지금 조회’로 가격을 갱신하세요.");
                })
              }
            >
              목록 저장
            </button>
          </div>
        )}
      </details>
      <details>
        <summary>
          네이버 쇼핑 검색 · {config?.naver ? "연결됨" : "키 미설정"}
        </summary>
        <p>
          {!admin
            ? "관리자만 검색할 수 있습니다."
            : !config?.naver
              ? "서버에 NAVER_CLIENT_ID와 NAVER_CLIENT_SECRET을 설정하면 여러 판매처의 상품을 검색할 수 있습니다."
              : "입력한 검색어만 네이버에 전달합니다. 중고·렌탈·해외직구를 제외한 관련 상품을 최대 10개 표시합니다. 표시 가격과 실제 결제가는 다를 수 있습니다."}
        </p>
        {admin && config?.naver && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              show(undefined);
              run(async () => show(await api("market/search", { query })));
            }}
          >
            <div className="coLine">
              <input
                minLength={2}
                maxLength={80}
                required
                value={query}
                onChange={(e) => type(e.target.value)}
                placeholder="상품명과 용량"
              />
              <button disabled={waiting}>
                <Search />
                검색
              </button>
            </div>
          </form>
        )}
        {results && (
          <>
            <small>
              {results.query} · {new Date(results.at).toLocaleString("ko-KR")} ·{" "}
              {results.items.length}건
            </small>
            {results.items.map((item, i) => (
              <div className="coLine" key={i}>
                <a target="_blank" rel="noreferrer" href={item.url}>
                  {item.title} <ExternalLink />
                </a>
                <span>
                  {item.shop} · {won(item.price)}
                </span>
              </div>
            ))}
          </>
        )}
      </details>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
