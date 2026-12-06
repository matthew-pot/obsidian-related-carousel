import { test } from "node:test";
import assert from "node:assert/strict";
import { bottomInset } from "../src/inset";

test("bottom inset: the part of the view under the navigation bar, plus a gap", () => {
  // View to the bottom of an 844px screen; floating bar from 764 down
  assert.equal(bottomInset(844, 844, 764, 8), 88);
});

test("bottom inset: nothing covered gives 0, so the usual padding applies", () => {
  assert.equal(bottomInset(700, 844, 764, 8), 0); // the bar sits below the view (not floating)
  assert.equal(bottomInset(844, 844, Infinity, 8), 0); // no bar (tablet, desktop)
});

test("bottom inset: a view running past the bottom of the window is lifted back on screen", () => {
  assert.equal(bottomInset(900, 844, Infinity, 8), 64);
  assert.equal(bottomInset(900, 844, 764, 8), 144);
});
