import { test } from "node:test";
import assert from "node:assert/strict";
import { wrapMethod } from "../src/patch";

class Leaf {
  constructor(public name: string) {}
  open(file: string): string {
    return `${this.name}:${file}`;
  }
}

test("wrapper sees `this` and arguments, and undo restores the original", () => {
  const proto = Leaf.prototype;
  const original = proto.open;
  const undo = wrapMethod(proto, "open", (orig) => function (this: Leaf, file: string) {
    return file.endsWith(".md") ? `reel(${this.name}:${file})` : Reflect.apply(orig, this, [file]);
  });
  const leaf = new Leaf("a");
  assert.equal(leaf.open("x.md"), "reel(a:x.md)");
  assert.equal(leaf.open("x.png"), "a:x.png");
  undo();
  assert.equal(proto.open, original);
  assert.equal(leaf.open("x.md"), "a:x.md");
});

test("undo after another plugin wrapped the method keeps that plugin working", () => {
  const proto = Leaf.prototype;
  const original = proto.open;
  const undo = wrapMethod(proto, "open", (orig) => function (this: Leaf, file: string) {
    return "ours+" + Reflect.apply(orig, this, [file]);
  });
  const ours = proto.open;
  // Another plugin wraps after us
  proto.open = function (this: Leaf, file: string) {
    return "theirs+" + Reflect.apply(ours, this, [file]);
  };
  const theirs = proto.open;
  undo();
  assert.equal(proto.open, theirs);
  assert.equal(new Leaf("b").open("y.md"), "theirs+b:y.md");
  proto.open = original;
});
