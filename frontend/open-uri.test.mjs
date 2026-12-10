import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { familyUri, itemPages, linkedItem } from "./src/open-uri.ts";

test("the manifest and the interface agree on each family address", () => {
  const manifest = JSON.parse(readFileSync(new URL("../faustus-plugin.json", import.meta.url), "utf8"));
  const normalRoutes = Object.keys(itemPages).map((kind) => ({
    uri: `hoard://dorian/${kind}/{id}`, path: `/#/${kind}/{id}`,
  }));
  const alias = { uri: "hoard://dorian/source-reference/{id}", path: "/#/source/{id}" };
  const caseRoute = { uri: "hoard://dorian/comparison/{id}", locator: "case:{case_id}", path: "/#/comparison/{id}?case={case_id}" };
  const contrastRoute = { uri: "hoard://dorian/comparison/{id}", locator: "against:{comparison_id}",
    path: "/#/comparison/{id}?against={comparison_id}" };
  assert.deepEqual(new Set(manifest["x-family"].open), new Set([...normalRoutes, alias, caseRoute, contrastRoute]));
  assert.equal(familyUri("comparison", "fixture", "case:a/b #2"), "hoard://dorian/comparison/fixture#case:a%2Fb%20%232");
  assert.deepEqual(linkedItem("#/comparison/fixture?case=a%2Fb%20%232"), { kind: "comparison", id: "fixture", caseKey: "a/b #2" });
  assert.equal(familyUri("comparison", "fixture", "against:fictional"), "hoard://dorian/comparison/fixture#against:fictional");
  assert.deepEqual(linkedItem("#/comparison/fixture?against=fictional"),
    { kind: "comparison", id: "fixture", previousRequestId: "fictional" });
  assert.deepEqual(linkedItem(alias.path.replace("/#", "#").replace("{id}", "evidence")), {
    kind: "source", id: "evidence",
  });
  for (const kind of Object.keys(itemPages)) {
    assert.equal(familyUri(kind, "a b+ñ"), `hoard://dorian/${kind}/a%20b%2B%C3%B1`);
    assert.deepEqual(linkedItem(`#/${kind}/a%20b%2B%C3%B1`), { kind, id: "a b+ñ" });
  }
});

test("only a supported family address with a single safe segment names an item", () => {
  for (const hash of [
    "", "#", "#/claim/", "#/claim", "#/migration/1", "#/claim/a/b", "#/claim/a?x=1",
    "#/claim/%2E%2E", "#/claim/a%2Fb", "#/claim/a%5Cb", "#/claim/%00", "#/claim/%20",
    "#/claim/%E0%A4%A", "#claim/c1", "#/CLAIM/c1", "#/to-string/a",
    "#/source/" + "x".repeat(201), null, undefined,
  ]) assert.equal(linkedItem(hash), null, String(hash));
});
