import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { database, transaction } from "../db/client";
import { HttpError } from "../http/errors";
import type { RunEvent, RunRequest, RunView } from "./contracts";
import { locateSelectedText } from "../projects/selection";
import { matchesCodeReference } from "../projects/code-reference";
import type { SourceFile } from "../core/contracts";

export async function appendEvent(
  client: PoolClient,
  runId: string,
  type: string,
  payload: RunEvent["payload"],
) {
  await client.query("SELECT id FROM runs WHERE id = $1 FOR UPDATE", [runId]);
  await client.query(
    `INSERT INTO run_events(run_id, seq, type, payload)
     SELECT $1, coalesce(max(seq), 0) + 1, $2, $3 FROM run_events WHERE run_id = $1`,
    [runId, type, JSON.stringify(payload)],
  );
}

export async function recordEvent(
  runId: string,
  type: string,
  payload: RunEvent["payload"],
) {
  await transaction((client) => appendEvent(client, runId, type, payload));
}

export async function createRun(
  projectId: string,
  input: RunRequest,
): Promise<string> {
  return transaction(async (client) => {
    const project = await client.query(
      "SELECT head_version_id FROM projects WHERE id = $1 FOR UPDATE",
      [projectId],
    );
    if (!project.rowCount) throw new HttpError(404, "项目不存在。");
    const existing = await client.query(
      "SELECT id, request_payload = $3::jsonb AS same_request FROM runs WHERE project_id = $1 AND request_id = $2",
      [projectId, input.requestId, JSON.stringify(input)],
    );
    if (existing.rowCount) {
      if (!existing.rows[0].same_request)
        throw new HttpError(409, "请求 ID 已用于另一个变更。");
      return existing.rows[0].id;
    }
    if (project.rows[0].head_version_id !== input.baseVersionId) {
      throw new HttpError(409, "项目版本已变更，请刷新后重试。");
    }
    if (input.kind === "generate" && (input.selection || input.codeReference)) {
      if (input.selection && input.selection.versionId !== input.baseVersionId)
        throw new HttpError(409, "点选的版本已过期，请重新选择。");
      if (input.codeReference && input.codeReference.versionId !== input.baseVersionId)
        throw new HttpError(409, "引用的代码版本已过期，请重新加入聊天。");
      const baseline = await client.query<{ source_files: SourceFile[] }>(
        "SELECT source_files FROM versions WHERE project_id = $1 AND id = $2",
        [projectId, input.baseVersionId],
      );
      const files = baseline.rows[0].source_files;
      if (input.codeReference && !matchesCodeReference(files, input.codeReference))
        throw new HttpError(422, "引用的文件或选中代码与当前版本不符。");
      if (input.selection) {
        try {
          const target = locateSelectedText(files, input.selection.elementId);
          if (target.text !== input.selection.text)
            throw new Error("目标文本已变更，请重新点选。");
        } catch (error) {
          throw new HttpError(
            422,
            error instanceof Error ? error.message : "无法定位目标。",
          );
        }
      }
    }
    const draft = await client.query(
      "SELECT revision, changed_files = $2::jsonb AS matches FROM drafts WHERE project_id = $1",
      [projectId, JSON.stringify(input.kind === "edit" ? input.files : [])],
    );
    if (input.kind === "generate" && draft.rowCount)
      throw new HttpError(409, "请先应用或丢弃手工草稿，再提交需求。");
    if (
      input.kind === "edit" &&
      input.draftRevision !== undefined &&
      (!draft.rowCount ||
        draft.rows[0].revision !== input.draftRevision ||
        !draft.rows[0].matches)
    ) {
      throw new HttpError(409, "草稿版本已变更，请重新保存后应用。");
    }
    const active = await client.query(
      "SELECT 1 FROM runs WHERE project_id = $1 AND status IN ('queued', 'running')",
      [projectId],
    );
    if (active.rowCount) throw new HttpError(409, "项目正在处理另一个任务。");
    const id = randomUUID();
    await client.query(
      "INSERT INTO runs(id, project_id, base_version_id, request_id, kind, request_payload) VALUES ($1,$2,$3,$4,$5,$6)",
      [
        id,
        projectId,
        input.baseVersionId,
        input.requestId,
        input.kind,
        JSON.stringify(input),
      ],
    );
    await appendEvent(client, id, "queued", { message: "任务已排队" });
    return id;
  });
}

export async function listRuns(projectId: string): Promise<RunView[]> {
  const result = await database().query(
    `SELECT id, kind, status, request_payload, error_code, result_version_id,
     (SELECT payload->>'message' FROM run_events e WHERE e.run_id = runs.id AND e.type = 'failed' ORDER BY seq DESC LIMIT 1) AS error_message,
     (SELECT v.summary FROM versions v WHERE v.id = runs.result_version_id) AS summary
     FROM runs WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [projectId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    status: row.status,
    request: row.request_payload.request ?? "应用手工修改",
    errorCode: row.error_code,
    errorMessage: row.error_message,
    resultVersionId: row.result_version_id,
    summary: row.summary,
  }));
}

export async function getRunStatus(id: string): Promise<RunView["status"]> {
  const result = await database().query(
    "SELECT status FROM runs WHERE id = $1",
    [id],
  );
  if (!result.rowCount) throw new HttpError(404, "任务不存在。");
  return result.rows[0].status;
}

export async function eventsAfter(
  id: string,
  seq: number,
): Promise<RunEvent[]> {
  const result = await database().query(
    "SELECT seq, type, payload FROM run_events WHERE run_id = $1 AND seq > $2 ORDER BY seq LIMIT 100",
    [id, seq],
  );
  return result.rows;
}

export async function failRun(id: string, code: string, message: string) {
  await transaction(async (client) => {
    const result = await client.query(
      "UPDATE runs SET status = 'failed', error_code = $2, updated_at = now() WHERE id = $1 AND status = 'running' RETURNING id",
      [id, code],
    );
    if (!result.rowCount) return;
    const lastStage = await client.query<{ stage: string; roleId: string | null }>(
      `SELECT payload->>'stage' AS stage, payload->>'roleId' AS "roleId"
       FROM run_events WHERE run_id = $1 AND type = 'stage_started'
       ORDER BY seq DESC LIMIT 1`,
      [id],
    );
    const location = lastStage.rows[0];
    await appendEvent(client, id, "failed", {
      stage: location?.stage,
      roleId: location?.roleId ?? undefined,
      message,
    });
  });
}
