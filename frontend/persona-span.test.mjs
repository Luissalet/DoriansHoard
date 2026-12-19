import assert from "node:assert/strict";
import test from "node:test";
import { sourceSpan } from "./src/persona-span.ts";

test("maps textarea offsets to exact stored code point spans", () => {
  assert.deepEqual(sourceSpan("🧭📎\r\nx", 5, 6), { start: 4, end: 5 });
  assert.deepEqual(sourceSpan("x\r\ná", 1, 2), { start: 1, end: 3 });
  assert.deepEqual(sourceSpan("a📎b", 1, 3), { start: 1, end: 2 });
  assert.deepEqual(sourceSpan("a\rb", 2, 3), { start: 2, end: 3 });
});

test("rejects both invalid and collapsed selections", () => {
  assert.equal(sourceSpan("a📎b", 2, 3), null);
  assert.equal(sourceSpan("a📎b", 1, 2), null);
  assert.equal(sourceSpan("short", 4, 10), null);
  assert.equal(sourceSpan("short", 2, 2), null);
});
