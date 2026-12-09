import { randomUUID } from "node:crypto";
import { database, transaction } from "../db/client";
import { getTemplate, listTemplates } from "../catalog/repository";
import { runners } from "../core/extensions";
import { discardArtifact } from "../preview/artifacts";
import { previewUrl } from "../preview/urls";
import { verifyArtifact } from "../preview/verify";
import { HttpError } from "../http/errors";
import type { SourceFile } from "../core/contracts";
import type { DraftView } from "./drafts";

export interface ProjectView {
  id: string;
  name: string;
  templateName: string;
  headVersionId: string;
  summary: string;
  files: SourceFile[];
  previewUrl: string;
  draft: DraftView | null;
  writablePaths: string[];
}

export interface VersionSummary {
  id: string;
  summary: string;
  createdAt: string;
}

export interface VersionView extends VersionSummary {
  files: SourceFile[];
  previewUrl: string;
}

export async function listProjectVersions(projectId: string): Promise<VersionSummary[]> {
  const result = await database().query(
    `SELECT v.id, v.summary, v.created_at
     FROM projects p LEFT JOIN versions v ON v.project_id = p.id
     WHERE p.id = $1 ORDER BY v.created_at DESC, v.id DESC`,
    [projectId],
  );
  if (!result.rowCount) throw new HttpError(404, "项目不存在。");
  return result.rows.filter((row) => row.id).map((row) => ({
    id: row.id, summary: row.summary, createdAt: row.created_at.toISOString(),
  }));
}

export async function getProjectVersion(projectId: string, versionId: string): Promise<VersionView> {
  const result = await database().query(
    "SELECT id, summary, created_at, source_files, artifact_id FROM versions WHERE project_id = $1 AND id = $2",
    [projectId, versionId],
  );
  if (!result.rowCount) throw new HttpError(404, "项目版本不存在。");
  const row = result.rows[0];
  return {
    id: row.id, summary: row.summary, createdAt: row.created_at.toISOString(),
    files: row.source_files, previewUrl: previewUrl(row.artifact_id),
  };
}

export async function createProject(
  name: string,
  templateId: string,
): Promise<string> {
  const template = (await listTemplates()).find(
    (item) => item.id === templateId,
  );
  if (!template) throw new HttpError(400, "请选择已发布的模板。");
  const runner = runners.resolve(template.runner);
  if (runner.stackId !== template.stackId)
    throw new HttpError(400, "模板与运行器不兼容。");
  const result = await runner.build(template, template.files);
  if (result.diagnostics.length)
    throw new HttpError(422, result.diagnostics[0].message);
  const projectId = randomUUID();
  const versionId = randomUUID();
  try {
    const diagnostics = await verifyArtifact(
      result.artifactId,
      AbortSignal.timeout(20_000),
    );
    if (diagnostics.length) throw new HttpError(422, diagnostics[0].message);
    await transaction(async (client) => {
      // Recheck publication under lock, so concurrent retirement cannot create a new project.
      const published = await client.query(
        "SELECT 1 FROM catalog_items WHERE kind = 'template' AND id = $1 AND enabled AND published_version = $2 FOR SHARE",
        [template.id, template.version],
      );
      if (!published.rowCount)
        throw new HttpError(409, "模板版本已变更，请重新选择。");
      await client.query(
        "INSERT INTO projects(id, name, template_id, template_version) VALUES ($1, $2, $3, $4)",
        [projectId, name, template.id, template.version],
      );
      await client.query(
        `INSERT INTO versions(id, project_id, source_files, artifact_id, template_id, template_version, summary)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          versionId,
          projectId,
          JSON.stringify(template.files),
          result.artifactId,
          template.id,
          template.version,
          "已初始化项目工作区",
        ],
      );
      await client.query(
        "UPDATE projects SET head_version_id = $2 WHERE id = $1",
        [projectId, versionId],
      );
    });
  } catch (error) {
    await discardArtifact(result.artifactId);
    throw error;
  }
  return projectId;
}

export async function listProjects(): Promise<
  { id: string; name: string; createdAt: string }[]
> {
  const result = await database().query(
    "SELECT id, name, created_at FROM projects ORDER BY created_at DESC LIMIT 50",
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    createdAt: row.created_at.toISOString(),
  }));
}

export async function deleteProject(id: string): Promise<void> {
  const artifactIds = await transaction(async (client) => {
    const project = await client.query("SELECT id FROM projects WHERE id = $1 FOR UPDATE", [id]);
    if (!project.rowCount) return [];

    const active = await client.query(
      "SELECT 1 FROM runs WHERE project_id = $1 AND status IN ('queued', 'running')",
      [id],
    );
    if (active.rowCount) throw new HttpError(409, "项目有任务正在等待或执行，请等任务结束后再删除。");

    // Release the references from the project and its runs before removing versions.
    await client.query("UPDATE projects SET head_version_id = NULL WHERE id = $1", [id]);
    await client.query("UPDATE runs SET base_version_id = NULL, result_version_id = NULL WHERE project_id = $1", [id]);
    await client.query("DELETE FROM drafts WHERE project_id = $1", [id]);
    const versions = await client.query<{ artifact_id: string }>(
      "DELETE FROM versions WHERE project_id = $1 RETURNING artifact_id",
      [id],
    );
    await client.query(
      "DELETE FROM run_events USING runs WHERE run_events.run_id = runs.id AND runs.project_id = $1",
      [id],
    );
    await client.query("DELETE FROM runs WHERE project_id = $1", [id]);
    await client.query("DELETE FROM projects WHERE id = $1", [id]);
    return versions.rows.map(({ artifact_id }) => artifact_id);
  });
  if (!artifactIds.length) return;

  // Remove files only after commit, and keep any previews shared by other versions.
  try {
    const orphaned = await database().query<{ id: string }>(
      `SELECT DISTINCT id FROM unnest($1::uuid[]) AS artifact(id)
       WHERE NOT EXISTS (SELECT 1 FROM versions WHERE artifact_id = artifact.id)`,
      [artifactIds],
    );
    const cleanup = await Promise.allSettled(orphaned.rows.map(({ id }) => discardArtifact(id)));
    for (const result of cleanup) {
      if (result.status === "rejected") console.error("Unable to remove deleted project preview", result.reason);
    }
  } catch (error) {
    console.error("Unable to clean up deleted project previews", error);
  }
}

export async function getProject(id: string): Promise<ProjectView> {
  const result = await database().query(
    `SELECT p.*, v.source_files, v.artifact_id, v.summary,
     d.base_version_id AS draft_base, d.revision AS draft_revision, d.changed_files AS draft_files
     FROM projects p JOIN versions v ON v.project_id = p.id AND v.id = p.head_version_id
     LEFT JOIN drafts d ON d.project_id = p.id WHERE p.id = $1`,
    [id],
  );
  if (!result.rowCount) throw new HttpError(404, "项目不存在。");
  const row = result.rows[0];
  const template = await getTemplate({
    id: row.template_id,
    version: row.template_version,
  });
  return {
    id: row.id,
    name: row.name,
    templateName: template.name,
    headVersionId: row.head_version_id,
    summary: row.summary,
    files: row.source_files,
    previewUrl: previewUrl(row.artifact_id),
    writablePaths: template.writablePaths,
    draft: row.draft_revision
      ? {
          baseVersionId: row.draft_base,
          revision: row.draft_revision,
          files: row.draft_files,
        }
      : null,
  };
}
