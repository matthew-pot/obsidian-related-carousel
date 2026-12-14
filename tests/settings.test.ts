import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, mergeSettings } from "../src/settings-defaults";

test("settings: missing or broken data gives the defaults", () => {
  assert.deepEqual(mergeSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(mergeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(mergeSettings("oops"), DEFAULT_SETTINGS);
  assert.deepEqual(mergeSettings({}), DEFAULT_SETTINGS);
});

test("settings: values of the wrong type and unknown keys are ignored", () => {
  const s = mergeSettings({ autoOpen: "no", gestures: false, relatedLimit: "50", unknown: 1 });
  assert.equal(s.autoOpen, true);
  assert.equal(s.gestures, false);
  assert.equal(s.relatedLimit, DEFAULT_SETTINGS.relatedLimit);
  assert.ok(!("unknown" in s));
});

test("settings: numbers are rounded and kept in range", () => {
  const s = mergeSettings({ relatedLimit: 0, linkWeightPercent: 140, titleWeightPercent: 80, bodyWeightPercent: -5, cutoffPercent: 0, hubLimit: 12.6 });
  assert.equal(s.relatedLimit, 1);
  assert.equal(s.linkWeightPercent, 100);
  assert.equal(s.titleWeightPercent, 50);
  assert.equal(s.bodyWeightPercent, 0);
  assert.equal(s.cutoffPercent, 1);
  assert.equal(s.hubLimit, 13);
  assert.equal(mergeSettings({ relatedLimit: 999 }).relatedLimit, 200);
});

test("settings: the old tagLimit becomes the related notes limit, unless relatedLimit is set", () => {
  assert.equal(mergeSettings({ tagLimit: 40 }).relatedLimit, 40);
  assert.equal(mergeSettings({ tagLimit: 40, relatedLimit: 20 }).relatedLimit, 20);
});

test("settings: the body word hint is on by default and can be turned off", () => {
  assert.equal(DEFAULT_SETTINGS.bodyHint, true);
  assert.equal(mergeSettings({ bodyHint: false }).bodyHint, false);
  assert.equal(mergeSettings({ bodyHint: "no" }).bodyHint, true);
});
