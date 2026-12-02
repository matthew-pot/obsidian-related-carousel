import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNetwork, rankRelated, walk, RESTART } from "../src/relevance";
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
