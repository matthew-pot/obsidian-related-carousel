import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyLayer, buildNetwork, channelWeights, prepareRelevance, rankPrepared, rankRelated, walk, RESTART } from "../src/relevance";
import type { NoteTags } from "../src/reel";

const note = (path: string, ...tags: string[]): NoteTags => ({ path, mtime: 0, tags: new Set(tags) });
const links = (edges: Record<string, string[]>) => new Map(Object.entries(edges).map(([k, v]) => [k, new Set(v)]));
const fillers = (n: number, tag?: string) => Array.from({ length: n }, (_, i) => note(`f${i}`, ...(tag && i < 0 ? [tag] : [])));

test("the walk is a probability distribution and the fixed point of r = αe + (1−α)Pᵀr", () => {
  const notes = [note("o", "x"), note("a", "x"), note("b"), note("c", "y"), note("d", "y")];
  const net = buildNetwork(notes, links({ o: ["b"], b: ["c"] }), 1, 30);
  const e = new Float64Array(5);
  e[0] = 1;
  const r = walk(net, e, 0.5, RESTART);
  assert.ok(Math.abs(r.reduce((s, v) => s + v, 0) - 1) < 1e-9);
  // Applying one more step of the equation to r gives r back
  const r2 = walk(net, e, 0.5, RESTART, r, 1);
  assert.ok(r2.every((v, i) => Math.abs(v - r[i]!) < 1e-6));
});

test("direct link beats a link two steps away; unrelated components are left out", () => {
  const notes = [note("o"), note("a"), note("b"), note("z1"), note("z2"), ...fillers(20)];
  const ranked = rankRelated({ origin: "o", notes, links: links({ o: ["a"], a: ["b"], z1: ["z2"] }), cutoff: 0.1, limit: 30, linkWeight: 0.5 });
  assert.deepEqual(ranked.map((r) => r.path), ["a", "b"]);
  assert.equal(ranked[0]?.linkOut, true);
  assert.equal(ranked[0]?.relative, 1);
});

test("a rare shared tag counts more than a common one (IDF falls out of the network)", () => {
  // N = 200; #rare on 5 notes, #common on 25 notes (12.5%, kept because 25 <= 30)
  const notes: NoteTags[] = [note("o", "rare", "common"), note("x", "rare"), note("y", "common")];
  for (let i = 0; i < 197; i++) notes.push(note(`f${i}`, ...(i < 3 ? ["rare"] : []), ...(i >= 3 && i < 26 ? ["common"] : [])));
  const ranked = rankRelated({ origin: "o", notes, links: new Map(), cutoff: 0.1, limit: 30, linkWeight: 0.5 });
  const pos = (p: string) => ranked.findIndex((r) => r.path === p);
  assert.ok(pos("x") >= 0 && pos("y") >= 0 && pos("x") < pos("y"), JSON.stringify(ranked.slice(0, 6)));
  assert.deepEqual(ranked.find((r) => r.path === "x")?.sharedTags, ["rare"]);
});

test("links and tags combine: a note both linked and tagged ranks above one with only one of them", () => {
  const notes = [note("o", "t"), note("both", "t"), note("link"), note("tag", "t"), ...fillers(40)];
  const ranked = rankRelated({ origin: "o", notes, links: links({ o: ["both", "link"] }), cutoff: 0.1, limit: 30, linkWeight: 0.5 });
  assert.equal(ranked[0]?.path, "both");
  assert.equal(ranked.length, 3);
});

test("link weight: 100% uses only links, 0% only tags", () => {
  const notes = [note("o", "t"), note("link"), note("tag", "t"), ...fillers(40)];
  const l = links({ o: ["link"] });
  assert.deepEqual(rankRelated({ origin: "o", notes, links: l, cutoff: 0.1, limit: 30, linkWeight: 1 }).map((r) => r.path), ["link"]);
  assert.deepEqual(rankRelated({ origin: "o", notes, links: l, cutoff: 0.1, limit: 30, linkWeight: 0 }).map((r) => r.path), ["tag"]);
});

test("a popular note reached no more often than from a random start is not shown (lift ≤ 1)", () => {
  // Every note links to "index"; the origin does too, but that says nothing specific about the origin
  const notes = [note("o"), note("index"), note("a"), ...fillers(30)];
  const edges: Record<string, string[]> = { o: ["index", "a"] };
  for (let i = 0; i < 30; i++) edges[`f${i}`] = ["index"];
  const ranked = rankRelated({ origin: "o", notes, links: links(edges), cutoff: 0.1, limit: 30, linkWeight: 0.5 });
  assert.ok(ranked.some((r) => r.path === "a"));
  for (const r of ranked) assert.ok(r.lift > 1);
});

test("excluded notes (hubs) and the limit are respected; links count in both directions", () => {
  const notes = [note("o"), note("a"), note("b"), note("c"), ...fillers(20)];
  const ranked = rankRelated({ origin: "o", notes, links: links({ a: ["o"], o: ["b", "c"] }), cutoff: 0.1, limit: 1, linkWeight: 0.5, exclude: new Set(["b"]) });
  assert.equal(ranked.length, 1);
  assert.ok(ranked[0]?.path !== "b");
  const all = rankRelated({ origin: "o", notes, links: links({ a: ["o"] }), cutoff: 0.1, limit: 30, linkWeight: 0.5 });
  assert.equal(all[0]?.path, "a");
  assert.equal(all[0]?.linkIn, true);
});

// ---- Word layers ----

const titles = (m: Record<string, string[]>) => new Map(Object.entries(m));
const many = (n: number, prefix = "f") => Array.from({ length: n }, (_, i) => note(`${prefix}${i}`));

test("with word weights at 0, the ranking is exactly the links-and-tags ranking", () => {
  const notes = [note("o", "t"), note("a", "t"), note("b"), note("c"), ...fillers(30)];
  const base = { origin: "o", notes, links: links({ o: ["b"], b: ["c"] }), cutoff: 0.1, limit: 30, linkWeight: 0.5 };
  const plain = rankRelated(base);
  const zero = rankRelated({ ...base, titleWeight: 0, bodyWeight: 0, titleWords: titles({ o: ["x"], c: ["x"] }), bodyTerms: new Map() });
  assert.deepEqual(zero.map((r) => [r.path, r.score]), plain.map((r) => [r.path, r.score]));
});

test("the walk with word layers is still a probability distribution and a fixed point", () => {
  const notes = [note("o", "x"), note("a"), note("b"), note("c"), note("d")];
  const net = buildNetwork(notes, links({ o: ["b"] }), 1, 30, {
    titleWords: titles({ o: ["hakone", "trip"], a: ["hakone"], c: ["trip"], d: ["trip"] }),
    bodyTerms: new Map([["o", new Map([["onsen", 3]])], ["d", new Map([["onsen", 1]])], ["b", new Map([["ramen", 2]])]]),
  });
  const w = channelWeights(0.5, 0.2, 0.2);
  assert.ok(Math.abs(w.link + w.tag + w.title + w.body - 1) < 1e-12);
  const e = new Float64Array(5);
  e[0] = 1;
  const r = walk(net, e, w, RESTART);
  assert.ok(Math.abs(r.reduce((s, v) => s + v, 0) - 1) < 1e-9);
  const r2 = walk(net, e, w, RESTART, r, 1);
  assert.ok(r2.every((v, i) => Math.abs(v - r[i]!) < 1e-6));
});

test("a note with no links or tags is found through a shared title word", () => {
  const notes = [note("箱根まとめ"), note("箱根旅行"), note("会議メモ"), ...many(30)];
  const tw = titles({ "箱根まとめ": ["箱根", "まとめ"], "箱根旅行": ["箱根", "旅行"], "会議メモ": ["会議", "メモ"] });
  const ranked = rankRelated({ origin: "箱根まとめ", notes, links: new Map(), cutoff: 0.1, limit: 30, linkWeight: 0.5, titleWeight: 0.2, titleWords: tw });
  assert.deepEqual(ranked.map((r) => r.path), ["箱根旅行"]);
  assert.deepEqual(ranked[0]?.sharedTitleWords, ["箱根"]);
});

test("a word in only one title keeps its share at the note, so one shared generic word is not overweighted", () => {
  // o and x share only "summary"; o and y share two tags
  const notes = [note("o", "onsen", "hakone"), note("x"), note("y", "onsen", "hakone"), ...many(40)];
  const ranked = rankRelated({
    origin: "o", notes, links: new Map(), cutoff: 0.1, limit: 30, linkWeight: 0.5,
    titleWeight: 0.2, titleWords: titles({ o: ["onsen", "summary"], x: ["hakone", "summary"], y: ["inn"] }),
  });
  assert.deepEqual(ranked.map((r) => r.path), ["y", "x"]);
});

test("a rare title word counts more than a common one (resource allocation, 1/df)", () => {
  // "hakone" is in 3 titles, "trip" in 20 (kept: 20 <= limit)
  const notes = [note("o"), note("x"), note("y"), ...many(200)];
  const m: Record<string, string[]> = { o: ["hakone", "trip"], x: ["hakone"], y: ["trip"] };
  for (let i = 0; i < 200; i++) m[`f${i}`] = i < 1 ? ["hakone"] : i < 19 ? ["trip"] : [];
  const ranked = rankRelated({ origin: "o", notes, links: new Map(), cutoff: 0.1, limit: 30, linkWeight: 0.5, titleWeight: 0.2, titleWords: titles(m) });
  const pos = (p: string) => ranked.findIndex((r) => r.path === p);
  assert.ok(pos("x") >= 0 && pos("y") >= 0 && pos("x") < pos("y"));
});

test("title words add to links: of two linked notes, the one sharing a title word ranks first", () => {
  const notes = [note("o"), note("plain"), note("worded"), ...many(30)];
  const ranked = rankRelated({
    origin: "o", notes, links: links({ o: ["plain", "worded"] }), cutoff: 0.1, limit: 30, linkWeight: 0.5,
    titleWeight: 0.2, titleWords: titles({ o: ["pagerank"], worded: ["pagerank"] }),
  });
  assert.deepEqual(ranked.map((r) => r.path), ["worded", "plain"]);
});

test("body words: distinctive shared keywords relate notes; words on every note do not", () => {
  // Every note uses "note"; o and a share "onsen", o and b share "ramen" once
  const notes = [note("o"), note("a"), note("b"), ...many(20)];
  const bt = new Map<string, Map<string, number>>();
  bt.set("o", new Map([["note", 5], ["onsen", 4], ["ramen", 1]]));
  bt.set("a", new Map([["note", 5], ["onsen", 3]]));
  bt.set("b", new Map([["note", 5], ["ramen", 1], ["udon", 4]]));
  for (let i = 0; i < 20; i++) bt.set(`f${i}`, new Map([["note", 2], ["udon", i < 1 ? 1 : 0]]));
  const ranked = rankRelated({ origin: "o", notes, links: new Map(), cutoff: 1, limit: 30, linkWeight: 0.5, bodyWeight: 0.3, bodyTerms: bt });
  assert.deepEqual(ranked.map((r) => r.path), ["a", "b"]);
  assert.deepEqual(ranked[0]?.sharedBodyWords, ["onsen"]);
  assert.ok(!ranked.some((r) => r.sharedBodyWords.includes("note")));
});

test("body layer keeps only each note's strongest words, and its transition weights sum to 1", () => {
  const tf = new Map<string, number>();
  for (let i = 0; i < 50; i++) tf.set(`w${i}`, 1 + (i % 3));
  const other = new Map([...tf].map(([w]) => [w, 1]));
  const layer = bodyLayer([tf, other, new Map()], () => false, 10);
  assert.equal(layer.noteItems[0]?.length, 10);
  assert.ok(Math.abs(layer.noteWeights[0]!.reduce((s, x) => s + x, 0) - 1) < 1e-12);
  for (const ws of layer.itemWeights) assert.ok(Math.abs(ws.reduce((s, x) => s + x, 0) - 1) < 1e-12);
  assert.equal(layer.noteItems[2]?.length, 0);
});

test("a prepared network gives the same ranking as rankRelated, for any starting note", () => {
  const notes = [note("o", "x"), note("a", "x"), note("b", "y"), note("c", "y"), note("d"), ...fillers(30)];
  const l = links({ o: ["b"], b: ["c"], c: ["d"], a: ["d"] });
  const base = { notes, links: l, cutoff: 0.1, limit: 30, linkWeight: 0.5 };
  const prepared = prepareRelevance(base);
  for (const origin of ["o", "a", "b", "c", "d"]) {
    const once = rankRelated({ ...base, origin });
    const reused = rankPrepared(prepared, { origin, links: l, limit: 30 });
    assert.deepEqual(reused, once, origin);
  }
  // Excluded notes are left out on the prepared network too
  assert.ok(!rankPrepared(prepared, { origin: "o", links: l, limit: 30, exclude: new Set(["b"]) }).some((r) => r.path === "b"));
  assert.deepEqual(rankPrepared(prepared, { origin: "missing", links: l, limit: 30 }), []);
});
