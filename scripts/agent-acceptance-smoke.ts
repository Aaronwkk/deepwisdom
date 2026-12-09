import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { loadRunContext } from "../src/agent/context";
import { executeRun } from "../src/agent/execute-run";
import { executeGraph } from "../src/agent/graph";
import { AgentError } from "../src/agent/model";
import type { AgentPlan, SourceFile } from "../src/core/contracts";
import { roles, workflows } from "../src/core/extensions";
import { database } from "../src/db/client";
import { createProject, getProject } from "../src/projects/repository";
import { eventsAfter, failRun } from "../src/runs/repository";

const workflow = { id: "acceptance-smoke", version: 1 };
const planner = { id: "acceptance-smoke-plan", version: 1 } as const;
const designer = { id: "designer", version: 999 } as const;
const generator = { id: "acceptance-smoke-generator", version: 1 } as const;
const reviewer = { id: "acceptance-smoke-review", version: 1 } as const;
const plan: AgentPlan = {
  title: "预约排序和筛选验收",
  deliverables: ["按日期排列预约", "按状态筛选预约"],
  steps: ["核实按日期降序，切换筛选后已隐藏的记录消失"],
  checks: [
    {
      description: "预约按日期降序",
      actions: [{ kind: "expect_text_order", first: "较晚预约", second: "较早预约" }],
    },
    {
      description: "筛选隐藏未完成的预约",
      actions: [
        { kind: "expect_text", text: "较早预约" },
        { kind: "select", label: "筛选状态", value: "done" },
        { kind: "expect_hidden", text: "较早预约" },
        { kind: "expect_text", text: "较晚预约" },
      ],
    },
  ],
};

function candidate(files: SourceFile[], defect?: "order" | "filter"): SourceFile[] {
  return files.map((file) => {
    if (file.path === "index.html") return {
      ...file,
      content: `<!doctype html><meta charset="utf-8"><title>预约验收</title>
        <label for="status">筛选状态</label>
        <select id="status"><option value="all">全部</option><option value="done">已完成</option></select>
        <ul></ul><script src="./app.js"></script>`,
    };
    if (file.path === "app.js") return {
      ...file,
      content: `const rows = [ { name: "较早预约", date: "2026-12-10", done: false },
        { name: "较晚预约", date: "2026-12-20", done: true } ];
        const filter = document.querySelector("select");
        const list = document.querySelector("ul");
        function render() {
          const shown = rows.filter((row) => ${defect === "filter" ? "true" : 'filter.value === "all" || row.done'});
          shown.sort((a, b) => ${defect === "order" ? "a.date.localeCompare(b.date)" : "b.date.localeCompare(a.date)"});
          list.replaceChildren(...shown.map((row) => {
            const item = document.createElement("li");
            item.textContent = row.name;
            return item;
          }));
        }
        filter.addEventListener("change", render);
        render();`,
    };
    return file;
  });
}

async function smoke() {
  const projectId = await createProject("Agent 交付验收", "static-web");
  const baseline = await getProject(projectId);
  const repaired: string[] = [];

  roles.register({ ...planner, capability: "plan", async invoke() {
    return { kind: "plan", ...plan };
  } });
  roles.register({ ...designer, capability: "context", async invoke() {
    throw new AgentError("DESIGN_INVALID", "页面布局结果无法使用");
  } });
  roles.register({ ...generator, capability: "generate", async invoke(input) {
    if (input.request === "timeout") {
      input.onModelCall?.();
      await setTimeout(60_000, undefined, { signal: input.signal });
    }
    const { headVersionId } = await getProject(projectId);
    if (input.diagnostics.length) {
      assert.equal(headVersionId, deliveredVersion || baseline.headVersionId);
      repaired.push(input.diagnostics[0].message);
    }
    return {
      kind: "candidate",
      summary: "预约验收",
      files: candidate(
        input.files,
        input.request === "filter" ? "filter" : input.request === "sort" && !input.diagnostics.length ? "order" : undefined,
      ),
      verification: { checkedActions: 0, viewport: { width: 1280, height: 900 } },
    };
  } });
  roles.register({ ...reviewer, capability: "review", async invoke(input) {
    assert.equal(input.plan?.checks?.length, 2);
    if (input.request === "retry") assert.deepEqual(input.changes, []);
    else assert.ok(input.changes?.some(({ path }) => path === "app.js"));
    assert.equal(input.verification?.checkedActions, 0);
    return { kind: "review", approved: true, diagnostics: [] };
  } });
  workflows.register({
    ...workflow,
    roles: { plan: planner, generate: generator, review: reviewer },
    preparation: [planner, designer],
    maxRepairs: 1,
  });

  async function run(request: string, baseVersionId: string) {
    const id = randomUUID();
    const payload = {
      kind: "generate", requestId: randomUUID(), baseVersionId, request,
    };
    await database().query(
      `INSERT INTO runs (id, project_id, base_version_id, request_id, kind, request_payload, status)
       VALUES ($1, $2, $3, $4, 'generate', $5, 'running')`,
      [id, projectId, baseVersionId, payload.requestId, JSON.stringify(payload)],
    );
    return id;
  }
  let deliveredVersion = "";
  const sort = await run("sort", baseline.headVersionId);
  try {
    await executeGraph(await loadRunContext(sort, workflow), AbortSignal.timeout(30_000));
  } finally {
    await failRun(sort, "SMOKE_FAILED", "排序验收结束");
  }
  assert.match(repaired[0], /预约按日期降序/);
  const sortEvents = await eventsAfter(sort, 0);
  assert.deepEqual(sortEvents.find(({ type }) => type === "plan_ready")?.payload.plan?.deliverables, plan.deliverables);
  assert.ok(sortEvents.some(({ type }) => type === "repair_requested"));
  const skippedDesign = sortEvents.findIndex(({ type }) => type === "design_skipped");
  const startedGeneration = sortEvents.findIndex(({ type, payload }) => type === "stage_started" && payload.stage === "generate");
  assert.ok(skippedDesign >= 0 && startedGeneration > skippedDesign);
  assert.deepEqual(
    sortEvents.filter(({ payload }) => payload.message === "预约按日期降序").map(({ type }) => type),
    ["acceptance_started", "acceptance_failed", "acceptance_started", "acceptance_passed"],
  );
  const delivered = await getProject(projectId);
  deliveredVersion = delivered.headVersionId;
  assert.notEqual(deliveredVersion, baseline.headVersionId);

  const filter = await run("filter", deliveredVersion);
  try {
    await assert.rejects(
      async () => executeGraph(await loadRunContext(filter, workflow), AbortSignal.timeout(30_000)),
      /筛选隐藏未完成的预约[\s\S]+state: 'hidden'|筛选隐藏未完成的预约[\s\S]+to be hidden/,
    );
  } finally {
    await failRun(filter, "VALIDATION_FAILED", "筛选验收失败");
  }
  assert.match(repaired[1], /筛选隐藏未完成的预约/);
  assert.equal((await getProject(projectId)).headVersionId, deliveredVersion);
  assert.ok((await fetch(delivered.previewUrl)).ok);
  const timeout = await run("timeout", deliveredVersion);
  assert.equal(await executeRun(timeout, new AbortController().signal, AbortSignal.timeout(1000), workflow), "RUN_TIMEOUT");
  const timeoutEvents = await eventsAfter(timeout, 0);
  assert.ok(timeoutEvents.some(({ type, payload }) => type === "stage_failed" &&
    payload.stage === "generate" && payload.modelCalls === 1 && (payload.durationMs ?? 0) > 0));
  assert.equal(timeoutEvents.at(-1)?.payload.stage, "generate");
  assert.equal((await getProject(projectId)).headVersionId, deliveredVersion);
  const retry = await run("retry", deliveredVersion);
  await executeGraph(await loadRunContext(retry, workflow), AbortSignal.timeout(30_000));
  assert.notEqual((await getProject(projectId)).headVersionId, deliveredVersion);
  console.log("PASS order repair, filter rejection, timeout location, and retry");
  console.log("Regression project and runs", { projectId, sort, filter, timeout, retry });
}

smoke().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => database().end());
