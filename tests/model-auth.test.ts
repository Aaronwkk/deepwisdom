import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewCandidate } from "../src/agent/model";
import { requestToolTurn } from "../src/agent/provider";
import { describeRunFailure, isModelAuthFailure } from "../src/runs/presentation";
import { reactTemplate } from "../src/templates/react";

test("tool and review requests report 401 without including the upstream error body", async (t) => {
  const model = { name: "test", apiKey: "test-key", baseUrl: "http://localhost" };
  const signal = new AbortController().signal;
  t.mock.method(globalThis, "fetch", async () => Response.json({
    error: { message: "Authentication Fails, Your api key: ****-key is invalid" },
  }, { status: 401 }));
  const expected = { code: "MODEL_AUTH_FAILED", message: "DeepSeek 拒绝了当前 API 令牌。" };

  await assert.rejects(requestToolTurn([], [], signal, model), expected);
  await assert.rejects(reviewCandidate({
    files: reactTemplate.files,
    request: "review",
    template: reactTemplate,
    model, signal, skills: [], diagnostics: [],
  }), expected);
});

test("previously saved 401 runs also show recovery guidance", () => {
  const run = {
    errorCode: "MODEL_REQUEST_FAILED",
    errorMessage: "模型工具调用请求失败（HTTP 401）。Authentication Fails, Your api key: ****-key is invalid",
  };
  assert.equal(isModelAuthFailure(run), true);
  assert.match(describeRunFailure(run), /更换令牌/);
  assert.doesNotMatch(describeRunFailure(run), /-key/);
});
