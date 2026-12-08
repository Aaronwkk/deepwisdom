import assert from "node:assert/strict";
import { test } from "node:test";
import {
  writeArtifact,
  readArtifactFile,
  discardArtifact,
} from "../src/preview/artifacts";

test("bundled preview assets can exceed the source file limit and remain readable", async () => {
  const content = "x".repeat(230_000);
  const id = await writeArtifact([{ path: "app.js", content }]);
  try {
    assert.equal(
      (await readArtifactFile(id, "app.js"))?.content.length,
      content.length,
    );
    assert.equal(await readArtifactFile(id, "../.env.local"), undefined);
  } finally {
    await discardArtifact(id);
  }
});
