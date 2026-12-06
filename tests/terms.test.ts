import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyTermCounts, proseOf, titleWords, useFallbackSegmenter, words } from "../src/terms";

test("title words: Japanese without spaces, particles, numbers and stopwords left out", () => {
  assert.deepEqual(titleWords("箱根まとめ"), ["箱根", "まとめ"]);
  assert.deepEqual(titleWords("旅行の感想"), ["旅行", "感想"]);
  assert.deepEqual(titleWords("宿の候補"), ["宿", "候補"]);
  assert.deepEqual(titleWords("Notes on Graph Theory"), ["notes", "graph", "theory"]);
  assert.deepEqual(titleWords("2026-12-06"), []);
  assert.deepEqual(titleWords("ＰａｇｅＲａｎｋ と HITS"), ["pagerank", "hits"]);
});

test("title words include aliases, once each", () => {
  assert.deepEqual(titleWords("箱根旅行", ["Hakone trip", "箱根"]), ["箱根", "旅行", "hakone", "trip"]);
});

test("without Intl.Segmenter, runs are split at script changes and long Han runs into pairs", () => {
  useFallbackSegmenter(true);
  try {
    assert.deepEqual(words("箱根まとめ"), ["箱根", "まとめ"]);
    assert.deepEqual(words("持ち物リスト"), ["持", "物", "リスト"]);
    assert.deepEqual(words("開催計画"), ["開催", "催計", "計画"]);
    assert.deepEqual(words("Graph theory, 2026"), ["graph", "theory"]);
  } finally {
    useFallbackSegmenter(false);
  }
});

test("prose leaves out code, URLs, link targets, tags and comments, and keeps link text", () => {
  const md = [
    "温泉の話。 [[箱根旅行|箱根の旅]] と [[予算メモ]]、[資料](https://example.com/onsen) を参照。",
    "```js",
    "const secret = 1;",
    "```",
    "#travel %%private note%% <span>強羅</span> `inline code` https://example.org/x",
  ].join("\n");
  const prose = proseOf(md);
  for (const gone of ["予算メモ", "example", "secret", "travel", "private", "inline", "span"]) assert.ok(!prose.includes(gone), gone);
  for (const kept of ["温泉", "箱根の旅", "資料", "強羅"]) assert.ok(prose.includes(kept), kept);
  assert.equal(bodyTermCounts("# 温泉まとめ\n本文", "温泉まとめ").has("温泉"), false);
  assert.equal(bodyTermCounts("# 温泉の話\n本文", "温泉まとめ").has("温泉"), true);
  const tf = bodyTermCounts("温泉 温泉 温泉 と 箱根");
  assert.equal(tf.get("温泉"), 3);
  assert.equal(tf.get("箱根"), 1);
  assert.equal(tf.has("と"), false);
});
