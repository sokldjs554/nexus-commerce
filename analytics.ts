export type Review = {
  id: number;
  rid: string;
  dt: string;
  product: string;
  stars: number;
  text: string;
  label: string;
  reason: string;
  danger: number;
  rev: number;
};
export type Draft = {
  id: number;
  review: number;
  rev: number;
  current: number;
  rid: string;
  product: string;
  kind: string;
  body: string;
  source: string;
  approved: number;
  text: string;
};
export type Store = {
  reviews: Review[];
  labels: string[];
  model: string;
  cloud: boolean;
  batch: { id: number; name: string; ms: number; errors: string[] };
  batches: { id: number; name: string }[];
  drafts: Draft[];
  logs: {
    id: number;
    rid: string;
    before: string;
    after: string;
    note: string;
    created: string;
  }[];
};
export const pending = (r: Review) => !!r.reason && !r.rev;
export const bad = (r: Review) => r.label !== "일반";
export const rate = (a: number, b: number) => (b ? (100 * a) / b : 0);
export const pct = (n: number) => n.toFixed(1) + "%";
export const offset = (dt: string, days: number) =>
  new Date(Date.parse(dt) + days * 86400000).toISOString().slice(0, 10);
export const fmt = (n: number) => n.toLocaleString("ko-KR");
export function analyze(s: Store, days: number) {
  const last = s.reviews.reduce((v, r) => (r.dt > v ? r.dt : v), "");
  const start = offset(last, 1 - days),
    prev = offset(start, -days);
  const now = s.reviews.filter((r) => r.dt >= start),
    before = s.reviews.filter((r) => r.dt >= prev && r.dt < start);
  const daily = Array.from({ length: days }, (_, i) => {
    const d = offset(start, i),
      rs = now.filter((r) => r.dt === d);
    return {
      date: d.slice(5).replace("-", "/"),
      전체: rs.length,
      불만: rs.filter(bad).length,
      검토: rs.filter(pending).length,
      평점: rs.reduce((a, r) => a + r.stars, 0) / (rs.length || 1),
    };
  });
  const issues = s.labels
    .slice(0, -1)
    .map((label) => ({
      label,
      value: now.filter((r) => r.label === label).length,
    }))
    .sort((a, b) => b.value - a.value);
  const groups = new Map<string, Review[]>();
  for (const r of now) {
    if (!groups.has(r.product)) groups.set(r.product, []);
    groups.get(r.product)!.push(r);
  }
  const ranked = [...groups]
    .map(([product, rows]) => {
      const earlier = before.filter((r) => r.product === product);
      const fail = rows.filter(bad),
        n = fail.length,
        val = rate(n, rows.length);
      // Match workflow.plan's label priority when a product has tied counts.
      const top = s.labels
        .slice(0, -1)
        .map((label) => ({
          label,
          value: fail.filter((r) => r.label === label).length,
        }))
        .sort((a, b) => b.value - a.value)[0];
      return {
        product,
        n,
        total: rows.length,
        val,
        top,
        prev: earlier.length,
        delta: earlier.length
          ? val - rate(earlier.filter(bad).length, earlier.length)
          : null,
        urgent: rows.some((r) => r.danger && pending(r)),
      };
    })
    .sort((a, b) => b.n - a.n || b.val - a.val);
  return { last, start, now, before, daily, issues, ranked };
}
