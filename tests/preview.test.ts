import assert from "node:assert/strict";
import { test } from "node:test";
import { staticTemplate } from "../src/templates/static";
import { staticRunner, validateFiles } from "../src/preview/static-runner";

test("runner rejects traversal, duplicate files, missing entries and invalid scripts", async () => {
  assert.match(
    validateFiles(staticTemplate, [
      ...staticTemplate.files,
      { path: "../.env", content: "secret" },
    ])[0].message,
    /越界/,
  );
  assert.match(
    validateFiles(staticTemplate, [
      ...staticTemplate.files,
      staticTemplate.files[0],
    ])[0].message,
    /重复/,
  );
  assert.match(
    validateFiles(staticTemplate, [staticTemplate.files[0]])[0].message,
    /缺少/,
  );
  const result = await staticRunner.build(
    staticTemplate,
    staticTemplate.files.map((file) =>
      file.path === "app.js" ? { ...file, content: "const =" } : file,
    ),
  );
  assert.equal(result.artifactId, "");
  assert.equal(result.diagnostics[0].stage, "build");
});
