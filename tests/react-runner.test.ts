import assert from "node:assert/strict";
import { test } from "node:test";
import { reactTemplate } from "../src/templates/react";
import { reactRunner } from "../src/preview/react-runner";

test("React runner preserves fixed entry files and rejects imports outside its source boundary", async () => {
  const entry = await reactRunner.build(
    reactTemplate,
    reactTemplate.files.map((file) =>
      file.path === "index.html"
        ? { ...file, content: "<script src='/secret'></script>" }
        : file,
    ),
  );
  assert.equal(entry.artifactId, "");
  assert.match(entry.diagnostics[0].message, /只读/);
  const escaped = await reactRunner.build(
    reactTemplate,
    reactTemplate.files.map((file) =>
      file.path === "src/App.tsx"
        ? {
            ...file,
            content:
              'import value from "../../../.env.local"; export default function App(){ return <h1>{value}</h1> }',
          }
        : file,
    ),
  );
  assert.equal(escaped.artifactId, "");
  assert.match(escaped.diagnostics[0].message, /只允许 React/);
  const assetRead = await reactRunner.build(
    reactTemplate,
    reactTemplate.files.map((file) =>
      file.path === "src/App.tsx"
        ? {
            ...file,
            content:
              'const asset = new URL("../../../.env.local", import.meta.url); export default () => <p>test</p>;',
          }
        : file,
    ),
  );
  assert.equal(assetRead.artifactId, "");
  assert.match(assetRead.diagnostics[0].message, /import.meta/);
});
