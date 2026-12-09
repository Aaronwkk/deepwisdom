import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { database, transaction } from "../src/db/client";
import { createProject } from "../src/projects/repository";
import { roles, workflows } from "../src/core/extensions";
import { loadRunContext } from "../src/agent/context";
import { executeGraph } from "../src/agent/graph";
import { appendEvent, failRun } from "../src/runs/repository";
import type { Skill } from "../src/core/contracts";

async function smoke() {
  const suffix = randomUUID().slice(0, 8);
  const generatorId = "generator-test-" + suffix;
  const reviewerId = "reviewer-test-" + suffix;
  const designerId = "designer-test-" + suffix;
  const skill: Skill = {
    id: "snapshot-test-" + suffix,
    version: 1,
    name: "版本快照验收",
    description: "验证运行中发布配置的语义。",
    body: "version one",
    stackIds: ["static"],
    roleIds: [generatorId],
    taskKinds: ["generate", "edit"],
  };
  await transaction(async (client) => {
    await client.query(
      "INSERT INTO catalog_items(kind,id,draft) VALUES ('skill',$1,$2)",
      [skill.id, JSON.stringify(skill)],
    );
    await client.query(
      "INSERT INTO catalog_versions(kind,item_id,version,definition) VALUES ('skill',$1,1,$2)",
      [skill.id, JSON.stringify(skill)],
    );
    await client.query(
      "UPDATE catalog_items SET published_version = 1 WHERE kind = 'skill' AND id = $1",
      [skill.id],
    );
  });
  const projectId = await createProject("角色注册与版本快照验收", "static-web");
  const project = await database().query(
    "SELECT head_version_id FROM projects WHERE id = $1",
    [projectId],
  );
  const baseVersionId = project.rows[0].head_version_id;
  const runId = randomUUID();
  await transaction(async (client) => {
    await client.query(
      "INSERT INTO runs(id, project_id, base_version_id, request_id, kind, request_payload, status) VALUES ($1,$2,$3,$4,'generate',$5,'running')",
      [
        runId,
        projectId,
        baseVersionId,
        randomUUID(),
        JSON.stringify({
          kind: "generate",
          requestId: randomUUID(),
          baseVersionId,
          request: "扩展角色验收",
        }),
      ],
    );
    await appendEvent(client, runId, "queued", { message: "注册角色验收" });
  });
  const invoked: string[] = [];
  roles.register({
    id: designerId, version: 1, capability: "context",
    async invoke() {
      invoked.push(designerId);
      return { kind: "context", summary: "已交接设计约束", data: { layout: "responsive" } };
    },
  });
  roles.register({
    id: generatorId,
    version: 1,
    capability: "generate",
    async invoke(input) {
      invoked.push(generatorId);
      assert.deepEqual(input.context?.[designerId], { layout: "responsive" });
      assert.equal(
        input.skills.find((item) => item.id === skill.id)?.body,
        "version one",
      );
      await transaction(async (client) => {
        await client.query(
          "INSERT INTO catalog_versions(kind,item_id,version,definition) VALUES ('skill',$1,2,$2)",
          [
            skill.id,
            JSON.stringify({ ...skill, version: 2, body: "version two" }),
          ],
        );
        await client.query(
          "UPDATE catalog_items SET published_version = 2 WHERE kind = 'skill' AND id = $1",
          [skill.id],
        );
      });
      return {
        kind: "candidate",
        files: input.files,
        summary: "已验证替换角色",
      };
    },
  });
  roles.register({
    id: reviewerId,
    version: 1,
    capability: "review",
    async invoke() {
      invoked.push(reviewerId);
      return { kind: "review", approved: true, diagnostics: [] };
    },
  });
  const workflowRef = { id: "workflow-test-" + suffix, version: 1 };
  workflows.register({
    ...workflowRef,
    preparation: [{ id: designerId, version: 1 }],
    roles: {
      generate: { id: generatorId, version: 1 },
      review: { id: reviewerId, version: 1 },
    },
    maxRepairs: 0,
  });
  const initial = await loadRunContext(runId);
  assert.equal(initial.workflow.id, "web-app-design");
  assert.deepEqual(initial.preparation.map(({ id }) => id), ["coordinator", "designer"]);
  const context = await loadRunContext(runId, workflowRef);
  assert.deepEqual(context.recentChanges, []);
  await executeGraph(context, AbortSignal.timeout(30_000));
  const result = await database().query(
    "SELECT status, execution_manifest, result_version_id FROM runs WHERE id = $1",
    [runId],
  );
  assert.equal(result.rows[0].status, "succeeded");
  assert.deepEqual(invoked, [designerId, generatorId, reviewerId]);
  assert.equal(
    result.rows[0].execution_manifest.roles[generatorId].skills[0].version,
    1,
  );
  const published = await database().query(
    "SELECT published_version FROM catalog_items WHERE kind = 'skill' AND id = $1",
    [skill.id],
  );
  assert.equal(published.rows[0].published_version, 2);
  const versions = await database().query(
    "SELECT count(*)::integer AS count FROM versions WHERE source_run_id = $1",
    [runId],
  );
  assert.equal(versions.rows[0].count, 1);
  const immutable = await database()
    .query(
      "UPDATE catalog_versions SET definition = '{}' WHERE kind = 'skill' AND item_id = $1 AND version = 1",
      [skill.id],
    )
    .then(
      () => false,
      () => true,
    );
  assert.equal(immutable, true);
  const versionId: string = result.rows[0].result_version_id;
  const followupId = randomUUID();
  const followup = {
    kind: "generate",
    requestId: randomUUID(),
    baseVersionId: versionId,
    request: "修改刚才交付的页面",
  };
  await database().query(
    `INSERT INTO runs(id, project_id, base_version_id, request_id, kind, request_payload, status)
     VALUES ($1, $2, $3, $4, 'generate', $5, 'running')`,
    [followupId, projectId, versionId, followup.requestId, JSON.stringify(followup)],
  );
  try {
    const followupContext = await loadRunContext(followupId);
    assert.equal(followupContext.workflow.id, "web-app");
    assert.deepEqual(followupContext.preparation.map(({ id }) => id), ["coordinator"]);
    assert.deepEqual(followupContext.recentChanges, [{
      versionId,
      request: "扩展角色验收",
      summary: (await database().query("SELECT summary FROM versions WHERE id = $1", [versionId])).rows[0].summary,
    }]);
  } finally {
    await failRun(followupId, "SMOKE_COMPLETE", "续改上下文验收结束");
  }
  await database().query(
    "UPDATE catalog_items SET enabled = false WHERE kind = 'skill' AND id = $1",
    [skill.id],
  );
  console.log(
    "PASS registered roles/workflow, Skill snapshots, immutable versions and follow-up context",
  );
}

smoke()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => database().end());
