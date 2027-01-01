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
