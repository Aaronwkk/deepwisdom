import assert from "node:assert/strict";
import { test } from "node:test";
import { designPage } from "../src/agent/designer";
import { reactTemplate } from "../src/templates/react";

function designResponse(args: string) {
  return Response.json({
    choices: [{
      message: {
        tool_calls: [{
          id: "design",
          type: "function",
          function: { name: "submit_design", arguments: args },
        }],
      },
    }],
  });
}

test("page design retries malformed arguments and uses a valid second result", async (t) => {
  const design = {
    summary: "打地鼠",
    sections: ["开局与计分区", "游戏棋盘"],
    mobileConstraints: ["棋盘适应竖屏宽度"],
  };
  const responses = [designResponse("{"), designResponse(JSON.stringify(design))];
  const fetch = t.mock.method(globalThis, "fetch", async () => responses.shift()!);
  const result = await designPage({
    request: "做一个 H5 小游戏",
    template: reactTemplate,
    files: reactTemplate.files,
    skills: [],
    diagnostics: [],
    signal: new AbortController().signal,
    model: { name: "test", apiKey: "test", baseUrl: "http://localhost" },
  });
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(result, {
    kind: "context",
    summary: design.summary,
    data: { sections: design.sections, mobileConstraints: design.mobileConstraints },
  });
});
