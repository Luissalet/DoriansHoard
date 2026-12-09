import { test } from "node:test";
import assert from "node:assert/strict";
import { linkedItem } from "./src/open-uri.ts";

test("a claim or a source address names one item", () => {
  assert.deepEqual(linkedItem("#/claim/c_7f3a"), { kind: "claim", id: "c_7f3a" });
  assert.deepEqual(linkedItem("#/source/3f2b9c1e-aa10-4c55-9d0e-000000000001"), {
    kind: "source",
    id: "3f2b9c1e-aa10-4c55-9d0e-000000000001",
  });
  assert.deepEqual(linkedItem("#/claim/a%2Bb"), { kind: "claim", id: "a+b" });
});

test("anything else is not an address of an item", () => {
  for (const hash of [
    "", "#", "#/claim/", "#/claim", "#/card/c1", "#/persona/p1", "#/review/r1", "#/claim/a/b", "#/claim/a?x=1",
    "#/claim/%2E%2E", "#/claim/a%2Fb", "#/claim/a%20b", "#/claim/%E0%A4%A", "#claim/c1", "#/CLAIM/c1",
    "#/source/" + "x".repeat(201), null, undefined,
  ])
    assert.equal(linkedItem(hash), null, String(hash));
});
