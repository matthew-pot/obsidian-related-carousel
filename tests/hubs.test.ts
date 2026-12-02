import { test } from "node:test";
import assert from "node:assert/strict";
import { baseSet, hits, rankHubs, type LinkGraph } from "../src/hubs";

function graph(edges: Record<string, string[]>, mtimes: Record<string, number> = {}): LinkGraph {
  const out = new Map<string, Set<string>>();
  const mtime = new Map<string, number>();
  for (const [u, vs] of Object.entries(edges)) {
    out.set(u, new Set(vs));
    for (const v of [u, ...vs]) mtime.set(v, mtimes[v] ?? 0);
  }
  return { out, mtime };
}

test("HITS hub vector is an eigenvector of AAᵀ", () => {
  const g = graph({ m: ["a", "b", "c", "o"], n: ["a", "b"], o: ["a"], p: ["c"] });
  const nodes = new Set(["m", "n", "o", "p", "a", "b", "c"]);
  const { hub } = hits(g, nodes);
  // (AAᵀh)(u) = Σ_{u→v} Σ_{w→v} h(w)
  const aat = (u: string) => {
    let s = 0;
    for (const v of g.out.get(u) ?? []) for (const [w, vs] of g.out) if (vs.has(v)) s += hub.get(w)!;
    return s;
  };
  const lambda = aat("m") / hub.get("m")!;
  for (const u of nodes) assert.ok(Math.abs(aat(u) - lambda * hub.get(u)!) < 1e-6, u);
  assert.ok(Math.abs([...hub.values()].reduce((s, h) => s + h * h, 0) - 1) < 1e-9);
});

test("a map-of-content note that links to the origin and its neighbors is the top hub", () => {
  const g = graph({
    moc: ["o", "a", "b", "c", "d"],
    moc2: ["a", "b", "c"],
    o: ["a", "b"],
    x: ["a"],
    far: ["f1", "f2", "f3", "f4", "f5", "f6"],
  });
  const hubs = rankHubs(g, "o", 10);
  assert.equal(hubs[0]?.path, "moc");
  assert.equal(hubs[0]?.relative, 1);
  assert.ok(hubs.some((h) => h.path === "moc2"));
  // One link is not a hub; notes outside the base set are not considered; the origin is never its own hub
  assert.ok(!hubs.some((h) => h.path === "x" || h.path === "far" || h.path === "o"));
  assert.ok(!baseSet(g, "o").has("far"));
});

test("notes below an even share of the hub mass are not hubs", () => {
  // Five notes with the same two links: equal hub scores, each exactly 1/m of the mass → none above average
  const g = graph({ o: ["a", "b"], p: ["a", "b"], q: ["a", "b"], r: ["a", "b"], s: ["a", "b"] });
  assert.deepEqual(rankHubs(g, "o", 10), []);
});

test("in-links are capped per node when building the base set", () => {
  const edges: Record<string, string[]> = { o: ["popular"] };
  for (let i = 0; i < 80; i++) edges[`fan${i}`] = ["popular"];
  const g = graph(edges, Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`fan${i}`, i])));
  const base = baseSet(g, "o", 50);
  assert.ok(base.has("fan79") && !base.has("fan0"));
  assert.equal([...base].filter((p) => p.startsWith("fan")).length, 50);
});
