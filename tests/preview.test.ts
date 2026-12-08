import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { staticTemplate } from "../src/templates/static";
import { staticRunner, validateFiles } from "../src/preview/static-runner";
import { previewUrl, validPreviewSignature } from "../src/preview/urls";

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

test("preview signatures reject another artifact, tampering and expiry", () => {
  process.env.PREVIEW_SECRET = randomBytes(32).toString("hex");
  const id = randomUUID();
  const path = new URL(previewUrl(id)).pathname.split("/");
  const [, , artifactId, expires, token] = path;
  assert.equal(validPreviewSignature(artifactId, expires, token), true);
  assert.equal(validPreviewSignature(randomUUID(), expires, token), false);
  assert.equal(validPreviewSignature(id, "1", token), false);
  assert.equal(validPreviewSignature(id, expires, "bad-token"), false);
});
