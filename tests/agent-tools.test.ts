import assert from "node:assert/strict";
import { test } from "node:test";
import { tools, type ToolContext } from "../src/agent/tools";
import { reactTemplate } from "../src/templates/react";

function context(): ToolContext {
  return {
    input: {
      request: "Build an app",
      template: reactTemplate,
      files: reactTemplate.files,
      skills: [],
      diagnostics: [],
      signal: AbortSignal.timeout(1000),
    },
    files: structuredClone(reactTemplate.files),
    revision: 0,
    builtRevision: -1,
    verifiedRevision: -1,
    artifactId: "",
    finished: null,
  };
}

test("the harness cannot deliver unverified source, including changes made after verification", async () => {
  const state = context();
  const finish = tools.resolve({ id: "finish_task", version: 1 });
  await assert.rejects(finish.execute({ summary: "Done" }, state), /inspect/);
  state.verifiedRevision = 0;
  await tools.resolve({ id: "write_file", version: 1 }).execute(
    {
      path: "src/components/Welcome.tsx",
      content: "export default () => <h1>Hello</h1>;",
    },
    state,
  );
  assert.equal(state.revision, 1);
  await assert.rejects(finish.execute({ summary: "Done" }, state), /inspect/);
});

test("file tools operate on the project and protect entry/configuration boundaries", async () => {
  const state = context();
  const write = tools.resolve({ id: "write_file", version: 1 });
  await assert.rejects(
    write.execute({ path: "../.env.local", content: "override" }, state),
    /not writable/,
  );
  await assert.rejects(
    write.execute({ path: "README.md", content: "override" }, state),
    /not writable/,
  );
  const read = tools.resolve({ id: "read_file", version: 1 });
  await assert.rejects(
    read.execute({ path: "../.env.local" }, state),
    /not found/,
  );
  assert.ok(await read.execute({ path: "README.md" }, state));
});

test("targeted patches reject stale or ambiguous matches without partial changes", async () => {
  const state = context();
  const patch = tools.resolve({ id: "replace_in_file", version: 1 });
  const original = state.files.find((file) => file.path === "src/App.tsx")!.content;
  await assert.rejects(patch.execute({ path: "src/App.tsx", search: "missing target", replacement: "new" }, state), /occurrence/);
  assert.equal(state.revision, 0);
  assert.equal(state.files.find((file) => file.path === "src/App.tsx")!.content, original);
  await patch.execute({ path: "src/App.tsx", search: "新的应用", replacement: "$& 新标题" }, state);
  assert.ok(state.files.find((file) => file.path === "src/App.tsx")!.content.includes("$& 新标题"));
});
