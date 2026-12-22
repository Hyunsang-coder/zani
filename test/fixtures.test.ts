import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compiledExample, fixtureFolder, makeFixtures } from "./make-fixtures.ts";

test("the Swift fixtures match this player (if not, run `npm run fixtures`, then `swift test`)", () => {
  const files = makeFixtures();
  assert.ok(readFileSync(compiledExample, "utf8") === files.get("gami.json"), "gami.compiled.json is out of date");
  for (const [name, content] of files) {
    if (typeof content === "string") assert.ok(readFileSync(fixtureFolder + name, "utf8") === content, `${name} is out of date`);
  }
});
