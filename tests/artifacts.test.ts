import assert from "node:assert/strict";
import { test } from "node:test";
import {
  writeArtifact,
  getArtifact,
  discardArtifact,
} from "../src/preview/artifacts";

test("bundled preview assets can exceed the source file limit and remain readable", async () => {
  const content = "x".repeat(230_000);
  const id = await writeArtifact([{ path: "app.js", content }]);
  try {
    assert.equal(getArtifact(id)[0].content.length, content.length);
  } finally {
    await discardArtifact(id);
  }
  assert.throws(() => getArtifact(id), /已失效/);
});
