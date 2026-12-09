import assert from "node:assert/strict";
import { z } from "zod";
import { database } from "../src/db/client";
import { inspectArtifact } from "../src/preview/verify";
import type { BrowserAction } from "../src/preview/browser-actions";

async function smoke() {
  const projectId = z.uuid().parse(process.argv[2]);
  const { rows } = await database().query<{ artifact_id: string }>(
    `SELECT v.artifact_id FROM projects p JOIN versions v ON v.id = p.head_version_id WHERE p.id = $1`,
    [projectId],
  );
  assert.ok(rows[0], "找不到已交付的博客版本");
  const actions: BrowserAction[] = [
    { kind: "expect_text", text: "在城市的褶皱里散步" },
    { kind: "click", selector: '.tagbar button:has-text("手艺")', name: "", role: "button" },
    { kind: "expect_hidden", text: "在城市的褶皱里散步" },
    { kind: "expect_text", text: "一把刻刀的四十年" },
    { kind: "click", selector: ".read-more", name: "", role: "button" },
    { kind: "expect_text", text: "返回列表" },
    { kind: "click", selector: ".reader .back", name: "", role: "button" },
    { kind: "expect_text", text: "文章索引" },
  ];
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const start = performance.now();
    const observation = await inspectArtifact(rows[0].artifact_id, AbortSignal.timeout(30_000), actions, viewport);
    assert.deepEqual(observation.diagnostics, []);
    console.log("PASS blog filter, reader and back", viewport.width, Math.round(performance.now() - start), "ms");
  }
}

smoke().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => database().end());
