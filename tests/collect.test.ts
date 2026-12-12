import { test } from "node:test";
import assert from "node:assert/strict";
import { TFile } from "obsidian";
import { ReelCache, collectReel } from "../src/collect";
import { DEFAULT_SETTINGS } from "../src/settings-defaults";

const pos = (offset: number) => ({ position: { start: { offset, line: 0, col: 0 }, end: { offset: offset + 1, line: 0, col: 0 } } });

function fakeApp() {
  const files = new Map<string, TFile>();
  const add = (path: string, mtime = 0) => files.set(path, new TFile(path, { mtime }));
  ["o.md", "fm.md", "a.md", "b.md", "emb.md", "back-old.md", "back-new.md", "embed-only.md", "t.md"].forEach((p, i) => add(p, i));
  add("img.png");
  // Enough untagged notes that the topic tag stays under the 10% cutoff
  for (let i = 0; i < 40; i++) add(`f${i}.md`);
  files.get("back-old.md")!.stat.mtime = 1;
  files.get("back-new.md")!.stat.mtime = 100;
  const caches: Record<string, unknown> = {
    "o.md": {
      frontmatterLinks: [{ link: "fm", key: "related" }],
      links: [{ link: "b", ...pos(50) }, { link: "a", ...pos(10) }, { link: "o", ...pos(60) }, { link: "missing", ...pos(70) }, { link: "a#h", ...pos(80) }],
      embeds: [{ link: "img.png", ...pos(20) }, { link: "emb", ...pos(30) }],
      frontmatter: { tags: ["Topic"] },
    },
    "back-old.md": { links: [{ link: "o", ...pos(0) }] },
    "back-new.md": { links: [{ link: "o", ...pos(0) }] },
    "embed-only.md": { embeds: [{ link: "o", ...pos(0) }] },
    "t.md": { tags: [{ tag: "#topic/sub" }] },
  };
  const resolvedLinks: Record<string, Record<string, number>> = {
    "o.md": { "fm.md": 1, "a.md": 2, "b.md": 1, "emb.md": 1, "img.png": 1 },
    "back-old.md": { "o.md": 1 },
    "back-new.md": { "o.md": 1 },
    "embed-only.md": { "o.md": 1 },
  };
  const byName = (link: string) => files.get(link.includes(".") ? link : `${link}.md`) ?? null;
  return {
    vault: { getMarkdownFiles: () => [...files.values()].filter((f) => f.extension === "md"), getAbstractFileByPath: (p: string) => files.get(p) ?? null },
    metadataCache: { resolvedLinks, getFileCache: (f: TFile) => caches[f.path] ?? {}, getFirstLinkpathDest: (lp: string) => byName(lp) },
  };
}

test("collector: links and tags fused into one ranking; embeds off drops embed-only links", async () => {
  const app = fakeApp();
  const o = app.vault.getAbstractFileByPath("o.md")!;
  const reel = await collectReel(app as never, o, { ...DEFAULT_SETTINGS });
  const paths = reel.map((e) => e.path);
  assert.equal(reel.find((e) => e.kind === "origin")?.path, "o.md");
  for (const p of ["fm.md", "a.md", "b.md", "emb.md", "back-new.md", "back-old.md", "embed-only.md", "t.md"]) assert.ok(paths.includes(p), p);
  assert.ok(!paths.includes("img.png") && !paths.includes("f0.md"));
  const t = reel.find((e) => e.path === "t.md");
  assert.deepEqual(t?.sharedTags, ["topic"]);
  assert.equal(t?.linkOut, undefined);
  // Relevance is non-increasing along the reel
  const rel = reel.filter((e) => e.kind === "related").map((e) => e.relevance ?? 0);
  for (let i = 1; i < rel.length; i++) assert.ok(rel[i]! <= rel[i - 1]! + 1e-12);

  const noEmbeds = await collectReel(app as never, o, { ...DEFAULT_SETTINGS, embedsAsLinks: false, expandNestedTags: false });
  const p2 = noEmbeds.map((e) => e.path);
  assert.ok(!p2.includes("emb.md") && !p2.includes("embed-only.md") && !p2.includes("t.md"));
});

test("collector: the cache gives the same carousel, and is rebuilt after invalidate() or a settings change", async () => {
  const app = fakeApp();
  let reads = 0;
  const getFileCache = app.metadataCache.getFileCache;
  app.metadataCache.getFileCache = (f: TFile) => {
    reads++;
    return getFileCache(f);
  };
  const o = app.vault.getAbstractFileByPath("o.md")!;
  const t = app.vault.getAbstractFileByPath("t.md")!;
  const cache = new ReelCache();
  const s = { ...DEFAULT_SETTINGS };
  const plain = await collectReel(app as never, o, s);
  const plainT = await collectReel(app as never, t, s);

  reads = 0;
  assert.deepEqual(await collectReel(app as never, o, s, undefined, cache), plain);
  const first = reads;
  assert.ok(first > 0);
  // Another starting note reuses the network: the metadata cache is not read again
  assert.deepEqual(await collectReel(app as never, t, s, undefined, cache), plainT);
  assert.equal(reads, first);

  cache.invalidate();
  await collectReel(app as never, o, s, undefined, cache);
  assert.ok(reads > first);
  const afterInvalidate = reads;
  await collectReel(app as never, o, { ...s, linkWeightPercent: 80 }, undefined, cache);
  assert.ok(reads > afterInvalidate);
});
