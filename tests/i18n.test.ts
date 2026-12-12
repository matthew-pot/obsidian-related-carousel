import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, resolveLocale } from "../src/i18n-data";

test("locales: every language defines exactly the English keys, with the same kind of value", () => {
  const keys = Object.keys(LOCALES.en).sort();
  for (const [code, strings] of Object.entries(LOCALES)) {
    assert.deepEqual(Object.keys(strings).sort(), keys, code);
    for (const k of keys) {
      const v = (strings as Record<string, unknown>)[k];
      const e = (LOCALES.en as Record<string, unknown>)[k];
      assert.equal(typeof v, typeof e, `${code}.${k}`);
      if (typeof v === "string") assert.ok(v.trim().length > 0, `${code}.${k} is empty`);
    }
  }
});

test("locales: language codes map to a supported locale", () => {
  assert.equal(resolveLocale("ja"), "ja");
  assert.equal(resolveLocale("JA"), "ja");
  assert.equal(resolveLocale("de-AT"), "de");
  assert.equal(resolveLocale("pt"), "pt-BR");
  assert.equal(resolveLocale("pt_PT"), "pt-BR");
  assert.equal(resolveLocale("zh-TW"), "zh-TW");
  assert.equal(resolveLocale("zh-HK"), "zh-TW");
  assert.equal(resolveLocale("zh-Hant"), "zh-TW");
  assert.equal(resolveLocale("zh-CN"), "zh");
  assert.equal(resolveLocale("zh"), "zh");
  assert.equal(resolveLocale("nl"), "en");
  assert.equal(resolveLocale(""), "en");
});
