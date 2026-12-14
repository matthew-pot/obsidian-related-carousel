import { test } from "node:test";
import assert from "node:assert/strict";
import { FEW_RELATED, buildReel, isCut, normalizeTags, originIndex, suggestBodyWords, visibleTicks, type ReelEntry } from "../src/reel";
import { resolveLocale, LOCALES } from "../src/i18n-data";

test("cutoff exemption for tags on `limit` notes or fewer", () => {
  // N = 200, a topic tag on 25 notes (12.5%) is kept because 25 <= 30
  assert.equal(isCut(25, 200, 0.1, 30), false);
  assert.equal(isCut(31, 200, 0.1, 30), true);
  assert.equal(isCut(30, 200, 0.1, 30), false);
  assert.equal(isCut(150, 2000, 0.1, 30), false);
  assert.equal(isCut(201, 2000, 0.1, 30), true);
});

test("nested tags expand to their parents and are case-insensitive", () => {
  assert.deepEqual([...normalizeTags(["#Travel/Hakone/Day1", "#travel"], true)].sort(), ["travel", "travel/hakone", "travel/hakone/day1"]);
  assert.deepEqual([...normalizeTags(["#Travel/Hakone"], false)], ["travel/hakone"]);
});

test("reel: hubs left (strongest next to the origin), related notes right, each note once", () => {
  const reel = buildReel({
    origin: "o",
    hubs: [{ path: "h1", relative: 1 }, { path: "h2", relative: 0.5 }],
    related: [
      { path: "a", relative: 1, linkOut: true, linkIn: false, sharedTags: [] },
      { path: "h1", relative: 0.9, linkOut: false, linkIn: true, sharedTags: [] },
      { path: "b", relative: 0.4, linkOut: false, linkIn: false, sharedTags: ["x"] },
    ],
    linkedToOrigin: new Set(["h1"]),
  });
  assert.deepEqual(reel.map((e) => `${e.kind}:${e.path}`), ["hub:h2", "hub:h1", "origin:o", "related:a", "related:b"]);
  assert.equal(originIndex(reel), 2);
  assert.equal(reel[1]?.linkOut, true);
});

test("slider thinning keeps origin, section starts, last and current", () => {
  const sections = [...Array(5).fill("hub"), "origin", ...Array(45).fill("related")] as const;
  const ticks = visibleTicks([...sections], 23, 100, 7);
  for (const must of [0, 4, 5, 6, 50, 23]) assert.ok(ticks.includes(must), `missing ${must}`);
  assert.ok(ticks.length < sections.length);
  assert.equal(visibleTicks([...sections], 0, 1000, 7).length, sections.length);
});

test("every locale defines every English key", () => {
  const keys = Object.keys(LOCALES.en);
  for (const [code, strings] of Object.entries(LOCALES)) {
    assert.deepEqual(Object.keys(strings).sort(), [...keys].sort(), code);
  }
  assert.equal(resolveLocale("pt"), "pt-BR");
  assert.equal(resolveLocale("zh-HK"), "zh-TW");
  assert.equal(resolveLocale("ja"), "ja");
  assert.equal(resolveLocale("xx"), "en");
});

test("body word hint: only while body words are off, the hint is on, and few notes are related", () => {
  const reel = (related: number): ReelEntry[] => [
    { path: "h", section: "hub", kind: "hub" },
    { path: "o", section: "origin", kind: "origin" },
    ...Array.from({ length: related }, (_, i): ReelEntry => ({ path: `r${i}`, section: "related", kind: "related" })),
  ];
  assert.equal(suggestBodyWords(reel(0), 0, true), true);
  assert.equal(suggestBodyWords(reel(FEW_RELATED - 1), 0, true), true);
  // Hubs do not count as related notes
  assert.equal(suggestBodyWords(reel(FEW_RELATED), 0, true), false);
  assert.equal(suggestBodyWords(reel(0), 20, true), false);
  assert.equal(suggestBodyWords(reel(0), 0, false), false);
  // An empty reel (the starting note is missing) gets no hint
  assert.equal(suggestBodyWords([], 0, true), false);
});
