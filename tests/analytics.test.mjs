import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../analytics.ts";

test("상품별 공동 1위는 전체 순위가 아닌 서버 분류 순서를 따른다", () => {
  const labels = ["배송 지연", "포장 파손", "일반"];
  const reviews = Array.from({ length: 12 }, (_, i) => ({
    product: i < 6 ? "A" : "B",
    dt: "2026-12-31",
    stars: 1,
    label: i < 3 ? labels[0] : labels[1],
  }));
  const { issues, ranked } = analyze({ reviews, labels }, 7);
  assert.equal(issues[0].label, "포장 파손");
  assert.deepEqual(ranked.find((x) => x.product === "A").top, {
    label: "배송 지연",
    value: 3,
  });
});

import { groupIssues, excerpts } from "../analytics.ts";
test("기간별 분모는 일반을 포함한 같은 상품 전체이며 비교 자료가 없으면 증감을 숨긴다", () => {
  const row = (product, label = "포장 파손") => ({
    product,
    label,
    text: "포장이 약해요",
  });
  const groups = groupIssues(
    [row("A"), row("A"), row("A", "일반"), row("B")],
    [row("A"), row("A", "일반"), row("C")],
  );
  assert.equal(groups.length, 2);
  const [a, b] = groups;
  assert.equal(a.total, 3);
  assert.equal(a.previous, 2);
  assert.equal(a.prev, 1);
  assert.equal(a.delta.toFixed(1), "16.7");
  assert.equal(a.rows.length, 2);
  assert.equal(excerpts(a.rows).length, 1);
  assert.equal(b.delta, null);
  assert.deepEqual(groupIssues([row("A", "일반")], []), []);
});
test("직전 리뷰가 있지만 해당 이슈가 없을 때는 0건으로 비교한다", () => {
  const [g] = groupIssues(
    [{ product: "A", label: "배송 지연" }],
    [{ product: "A", label: "일반" }],
  );
  assert.equal(g.prev, 0);
  assert.equal(g.delta, 100);
});
