import { z } from "zod";
import {
  filesSchema,
  templateSchema,
  type SourceFile,
} from "../core/contracts";
import { transaction } from "../db/client";
import { HttpError } from "../http/errors";
import { validateFiles } from "../preview/static-runner";

export interface DraftView {
  baseVersionId: string;
  revision: number;
  files: SourceFile[];
}

export const saveDraftSchema = z.object({
  baseVersionId: z.uuid(),
  revision: z.number().int().nonnegative(),
  files: filesSchema,
});

export async function saveDraft(
  projectId: string,
  body: z.infer<typeof saveDraftSchema>,
) {
  return transaction(async (client) => {
    const project = await client.query(
      "SELECT * FROM projects WHERE id = $1 FOR UPDATE",
      [projectId],
    );
    const row = project.rows[0];
    if (!row) throw new HttpError(404, "项目不存在。");
    if (row.head_version_id !== body.baseVersionId)
      throw new HttpError(409, "项目基线已变更，请刷新。");
    const active = await client.query(
      "SELECT 1 FROM runs WHERE project_id = $1 AND status IN ('queued','running')",
      [projectId],
    );
    if (active.rowCount) throw new HttpError(409, "任务运行中，请稍后编辑。");
    const definition = await client.query(
      "SELECT definition FROM catalog_versions WHERE kind = 'template' AND item_id = $1 AND version = $2",
      [row.template_id, row.template_version],
    );
    const diagnostics = validateFiles(
      templateSchema.parse(definition.rows[0].definition),
      body.files,
    );
    if (diagnostics.length) throw new HttpError(422, diagnostics[0].message);
    let result;
    if (body.revision === 0) {
      result = await client.query(
        "INSERT INTO drafts(project_id, base_version_id, changed_files) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING revision",
        [projectId, body.baseVersionId, JSON.stringify(body.files)],
      );
    } else {
      result = await client.query(
        "UPDATE drafts SET changed_files = $3, revision = revision + 1, updated_at = now() WHERE project_id = $1 AND base_version_id = $2 AND revision = $4 RETURNING revision",
        [
          projectId,
          body.baseVersionId,
          JSON.stringify(body.files),
          body.revision,
        ],
      );
    }
    if (!result.rowCount)
      throw new HttpError(409, "草稿已在其他页面修改，请刷新。");
    return result.rows[0].revision as number;
  });
}

export async function discardDraft(projectId: string, revision: number) {
  await transaction(async (client) => {
    await client.query("SELECT id FROM projects WHERE id = $1 FOR UPDATE", [
      projectId,
    ]);
    const active = await client.query(
      "SELECT 1 FROM runs WHERE project_id = $1 AND status IN ('queued','running')",
      [projectId],
    );
    if (active.rowCount) throw new HttpError(409, "请等待当前任务结束。");
    const result = await client.query(
      "DELETE FROM drafts WHERE project_id = $1 AND revision = $2 RETURNING project_id",
      [projectId, revision],
    );
    if (!result.rowCount) throw new HttpError(409, "草稿版本已变更，请刷新。");
  });
}
