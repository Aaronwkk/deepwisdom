import type { PoolClient } from "pg";
import {
  skillSchema,
  templateSchema,
  type RoleInput,
  type Skill,
  type VersionRef,
} from "../core/contracts";
import { roles, runners, workflows } from "../core/extensions";
import { transaction } from "../db/client";
import { routeSkills } from "../skills/router";
import { runRequestSchema } from "../runs/contracts";
import { AgentError } from "./model";
import { designWorkflow, followupWorkflow } from "./roles";
import { configuredModel } from "./model-settings";

async function loadRecentChanges(
  client: PoolClient,
  projectId: string,
  baseVersionId: string,
): Promise<NonNullable<RoleInput["recentChanges"]>> {
  const changes = await client.query<{
    versionId: string;
    request: string | null;
    summary: string;
  }>(
    `WITH RECURSIVE lineage AS (
       SELECT id, parent_id, source_run_id, summary, 1 AS depth
       FROM versions WHERE project_id = $1 AND id = $2
       UNION ALL
       SELECT v.id, v.parent_id, v.source_run_id, v.summary, l.depth + 1
       FROM lineage l JOIN versions v ON v.project_id = $1 AND v.id = l.parent_id
       WHERE l.depth < 8
     )
     SELECT l.id AS "versionId", LEFT(r.request_payload->>'request', 600) AS request,
            LEFT(l.summary, 600) AS summary
     FROM lineage l
     JOIN runs r ON r.project_id = $1 AND r.id = l.source_run_id AND r.status = 'succeeded'
     ORDER BY l.depth DESC`,
    [projectId, baseVersionId],
  );
  return changes.rows;
}

async function getRequiredSkills(
  client: PoolClient,
  refs: { id: string; version: number }[],
): Promise<Skill[]> {
  const result: Skill[] = [];
  for (const ref of refs) {
    const rows = await client.query(
      "SELECT definition FROM catalog_versions WHERE kind = 'skill' AND item_id = $1 AND version = $2",
      [ref.id, ref.version],
    );
    if (rows.rowCount) result.push(skillSchema.parse(rows.rows[0].definition));
  }
  return result;
}

export async function loadRunContext(
  runId: string,
  workflowRef?: VersionRef,
) {
  return transaction(async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const run = await client.query(
      `SELECT r.*, v.source_files, v.parent_id, t.definition AS template
       FROM runs r JOIN projects p ON p.id = r.project_id
       JOIN versions v ON v.project_id = p.id AND v.id = r.base_version_id
       JOIN catalog_versions t ON t.kind = 'template' AND t.item_id = v.template_id AND t.version = v.template_version
       WHERE r.id = $1 AND r.status = 'running'`,
      [runId],
    );
    if (!run.rowCount)
      throw new AgentError("INVALID_RUN", "任务已结束或基线不可读取。");
    const row = run.rows[0];
    const request = runRequestSchema.parse(row.request_payload);
    const template = templateSchema.parse(row.template);
    const runner = runners.resolve(template.runner);
    if (runner.stackId !== template.stackId)
      throw new Error("Template runner stack mismatch");
    const requiresDesign = request.kind === "generate" &&
      (request.workflow === "design" ||
        (request.workflow === undefined && !row.parent_id && !request.selection && !request.codeReference));
    const workflow = workflows.resolve(workflowRef ?? (requiresDesign ? designWorkflow : followupWorkflow));
    const published = await client.query(
      `SELECT v.definition FROM catalog_items i JOIN catalog_versions v
       ON v.kind = i.kind AND v.item_id = i.id AND v.version = i.published_version
       WHERE i.kind = 'skill' AND i.enabled`,
    );
    const required = await getRequiredSkills(client, template.requiredSkills);
    const publishedSkills = published.rows.map((item) =>
      skillSchema.parse(item.definition),
    );
    const routed: Record<string, Skill[]> = {};
    const preparation = workflow.preparation ?? (workflow.roles.plan ? [workflow.roles.plan] : []);
    const roleRefs = request.kind === "generate"
      ? [...preparation, workflow.roles.generate, workflow.roles.review] : [];
    for (const ref of roleRefs) {
      const role = roles.resolve(ref);
      routed[role.id] = routeSkills({
        template,
        roleId: role.id,
        kind: request.kind,
        published: publishedSkills,
        required,
      });
    }
    const manifest = {
      template: { id: template.id, version: template.version },
      runner: template.runner,
      workflow: { id: workflow.id, version: workflow.version },
      roles: Object.fromEntries(
        roleRefs.map((ref) => [
          ref.id,
          {
            role: ref,
            skills: routed[ref.id].map(({ id, version }) => ({ id, version })),
          },
        ]),
      ),
    };
    await client.query(
      "UPDATE runs SET execution_manifest = $2 WHERE id = $1",
      [runId, JSON.stringify(manifest)],
    );
    return {
      runId,
      projectId: row.project_id as string,
      baseVersionId: row.base_version_id as string,
      request,
      template,
      runner,
      workflow,
      preparation,
      model: request.kind === "generate" ? await configuredModel(client) : undefined,
      skills: routed,
      recentChanges: request.kind === "generate"
        ? await loadRecentChanges(client, row.project_id, row.base_version_id)
        : [],
      files: request.kind === "edit" ? request.files : row.source_files,
    };
  });
}

export type RunContext = Awaited<ReturnType<typeof loadRunContext>>;
