import { test } from "node:test";
import assert from "node:assert/strict";
import { TFile } from "obsidian";
import { BodyIndex } from "../src/bodyindex";
import { collectReel } from "../src/collect";
import { DEFAULT_SETTINGS } from "../src/settings-defaults";

function fakeVault(texts: Record<string, string>) {
  const files = new Map(Object.keys(texts).map((p) => [p, new TFile(p, { mtime: 1 })]));
  let reads = 0;
  const app = {
    vault: {
      getMarkdownFiles: () => [...files.values()],
      getAbstractFileByPath: (p: string) => files.get(p) ?? null,
      cachedRead: async (f: TFile) => {
        reads++;
        return texts[f.path] ?? "";
      },
    },
    metadataCache: { resolvedLinks: {}, getFileCache: () => ({}), getFirstLinkpathDest: () => null },
  };
  return { app, files, texts, reads: () => reads };
}

test("body words relate notes that have no links, tags or title words in common", async () => {
  const texts: Record<string, string> = {
    "o.md": "---\ntags: [x]\n---\n強羅の温泉と露天風呂。強羅で一泊。",
    "a.md": "露天風呂のある強羅の宿。",
    "b.md": "会議の議事録。",
  };
  for (let i = 0; i < 30; i++) texts[`f${i}.md`] = `買い物リスト ${i}`;
  const v = fakeVault(texts);
  const bodies = new BodyIndex(v.app as never);
  const o = v.files.get("o.md")!;
  const off = await collectReel(v.app as never, o, { ...DEFAULT_SETTINGS, hubLimit: 0 }, bodies);
  assert.equal(off.length, 1, "with body words off nothing is related");
  assert.equal(v.reads(), 0, "and no file is read");

  const on = await collectReel(v.app as never, o, { ...DEFAULT_SETTINGS, hubLimit: 0, bodyWeightPercent: 20 }, bodies);
  const a = on.find((e) => e.path === "a.md");
  assert.ok(a, JSON.stringify(on));
  assert.deepEqual([...(a.sharedBodyWords ?? [])].sort(), ["強羅", "露天風呂"].sort());
  assert.ok(!on.some((e) => e.path === "b.md"));
  const firstReads = v.reads();
  assert.equal(firstReads, 33);

  // A second build reads nothing; a changed note is read again
  await collectReel(v.app as never, o, { ...DEFAULT_SETTINGS, hubLimit: 0, bodyWeightPercent: 20 }, bodies);
  assert.equal(v.reads(), firstReads);
  v.texts["b.md"] = "強羅の露天風呂の会議。";
  v.files.get("b.md")!.stat.mtime = 2;
  const again = await collectReel(v.app as never, o, { ...DEFAULT_SETTINGS, hubLimit: 0, bodyWeightPercent: 20 }, bodies);
  assert.equal(v.reads(), firstReads + 1);
  assert.ok(again.some((e) => e.path === "b.md"));
});
