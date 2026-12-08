import type { PoolClient } from "pg";
import {
  skillSchema,
  templateSchema,
  type Skill,
  type VersionRef,
} from "../core/contracts";
import { roles, runners, workflows } from "../core/extensions";
import { transaction } from "../db/client";
import { routeSkills } from "../skills/router";
import { runRequestSchema } from "../runs/contracts";
import { AgentError } from "./model";
import "./roles";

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
  workflowRef: VersionRef = { id: "web-app", version: 2 },
) {
  return transaction(async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const run = await client.query(
      `SELECT r.*, v.source_files, t.definition AS template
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
    const workflow = workflows.resolve(workflowRef);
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
      skills: routed,
      files: request.kind === "edit" ? request.files : row.source_files,
    };
  });
}

export type RunContext = Awaited<ReturnType<typeof loadRunContext>>;
