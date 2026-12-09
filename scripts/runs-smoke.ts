import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const origin = "http://127.0.0.1:3000";
async function json(path: string, body?: unknown) {
  const response = await fetch(
    origin + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  return { status: response.status, data: await response.json() };
}

async function smoke() {
  const { data: created } = await json("/api/projects", {
    name: "任务一致性验收",
    templateId: "static-web",
  });
  const path = `/api/projects/${created.projectId}`;
  const { data: project } = await json(path);
  const input = {
    kind: "edit",
    requestId: randomUUID(),
    baseVersionId: project.headVersionId,
    files: project.files.map((file: { path: string; content: string }) =>
      file.path === "app.js" ? { ...file, content: "const =" } : file,
    ),
  };
  const [first, duplicate] = await Promise.all([
    json(path + "/runs", input),
    json(path + "/runs", input),
  ]);
  assert.equal(first.status, 202);
  assert.equal(duplicate.data.runId, first.data.runId);
  const conflict = await json(path + "/runs", {
    ...input,
    files: project.files,
  });
  assert.equal(conflict.status, 409);
  const stream = await fetch(
    origin + "/api/runs/" + first.data.runId + "/events",
  );
  const text = await stream.text();
  assert.match(text, /event: failed/);
  const { data: after } = await json(path);
  assert.equal(after.headVersionId, project.headVersionId);
  const replay = await fetch(
    origin + "/api/runs/" + first.data.runId + "/events",
    { headers: { "Last-Event-ID": "1" } },
  );
  const replayText = await replay.text();
  assert.doesNotMatch(replayText, /id: 1\n/);
  assert.match(replayText, /event: failed/);
  const good = await json(path + "/runs", {
    ...input,
    requestId: randomUUID(),
    files: project.files,
  });
  const successStream = await fetch(
    origin + "/api/runs/" + good.data.runId + "/events",
  );
  assert.match(await successStream.text(), /event: version_committed/);
  const { data: final } = await json(path);
  assert.notEqual(final.headVersionId, project.headVersionId);
  const stale = await json(path + "/runs", {
    ...input,
    requestId: randomUUID(),
  });
  assert.equal(stale.status, 409);
  const file = final.files.find((item: { path: string }) => item.path === "app.js");
  assert.ok(file);
  const reference = {
    versionId: final.headVersionId,
    path: file.path,
    lines: { start: 1, end: 1, text: file.content.split(/\r\n|\n|\r/)[0] },
  };
  for (const [codeReference, expected] of [
    [{ ...reference, versionId: project.headVersionId }, 409],
    [{ ...reference, path: "missing.js" }, 422],
    [{ ...reference, lines: { ...reference.lines, text: "different text" } }, 422],
    [{ ...reference, lines: { ...reference.lines, end: 200_001 } }, 422],
  ] as const) {
    const rejected = await json(path + "/runs", {
      kind: "generate",
      requestId: randomUUID(),
      baseVersionId: final.headVersionId,
      request: "基于引用修改代码",
      codeReference,
    });
    assert.equal(rejected.status, expected);
  }
  console.log(
    "PASS idempotency, failed candidate retention, event replay, stale baseline and invalid code references",
  );
}

smoke().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
