import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fixtureFolder, makeFixtures } from "./make-fixtures.ts";

test("the Swift fixtures match this player (if not, run `npm run fixtures`, then `swift test`)", () => {
  for (const [name, content] of makeFixtures()) {
    if (typeof content === "string") assert.ok(readFileSync(fixtureFolder + name, "utf8") === content, `${name} is out of date`);
  }
});
