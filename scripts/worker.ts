import { setTimeout } from "node:timers/promises";
import { database, transaction } from "../src/db/client";
import { appendEvent, failRun, recordEvent } from "../src/runs/repository";
import { loadRunContext } from "../src/agent/context";
import { executeGraph } from "../src/agent/graph";
import { AgentError } from "../src/agent/model";

const shutdown = new AbortController();
process.once("SIGINT", () => shutdown.abort());
process.once("SIGTERM", () => shutdown.abort());

async function worker() {
  const lock = await database().connect();
  lock.on("error", () => shutdown.abort());
  try {
    const result = await lock.query(
      "SELECT pg_try_advisory_lock(81735402) AS acquired",
    );
    if (!result.rows[0].acquired) throw new Error("已有 worker 正在运行。");
    const abandoned = await database().query(
      "SELECT id FROM runs WHERE status = 'running'",
    );
    for (const row of abandoned.rows)
      await failRun(row.id, "WORKER_RESTARTED", "任务执行被中断，请重新提交。");
    console.log("Worker ready");
    while (!shutdown.signal.aborted) {
      const id = await transaction(async (client) => {
        const next = await client.query(
          "SELECT id FROM runs WHERE status = 'queued' ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1",
        );
        if (!next.rowCount) return null;
        const runId: string = next.rows[0].id;
        await client.query(
          "UPDATE runs SET status = 'running', updated_at = now() WHERE id = $1",
          [runId],
        );
        await appendEvent(client, runId, "stage_started", {
          stage: "context",
          message: "读取基线与技能",
        });
        return runId;
      });
      if (!id) {
        await setTimeout(1000, undefined, { signal: shutdown.signal }).catch(
          () => {},
        );
        continue;
      }
      try {
        const context = await loadRunContext(id);
        await recordEvent(id, "stage_completed", {
          stage: "context",
          message: "已固定模板、角色与 Skill 版本",
        });
        await executeGraph(
          context,
          AbortSignal.any([shutdown.signal, AbortSignal.timeout(300_000)]),
        );
        console.log(`Completed ${id}`);
      } catch (error) {
        const code =
          error instanceof AgentError ? error.code : "EXECUTION_FAILED";
        const message =
          error instanceof Error ? error.message : "任务执行失败。";
        await failRun(id, code, message);
        console.error(`Failed ${id}: ${code}`);
      }
    }
  } finally {
    await lock.query("SELECT pg_advisory_unlock(81735402)").catch(() => {});
    lock.release();
  }
}

worker()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Worker failed");
    process.exitCode = 1;
  })
  .finally(() => database().end());
