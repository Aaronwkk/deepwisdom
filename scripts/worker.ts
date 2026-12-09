import { setTimeout } from "node:timers/promises";
import { database, transaction } from "../src/db/client";
import { appendEvent, failRun } from "../src/runs/repository";
import { executeRun } from "../src/agent/execute-run";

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
      const errorCode = await executeRun(id, shutdown.signal, AbortSignal.timeout(600_000));
      if (errorCode) console.error(`Failed ${id}: ${errorCode}`);
      else console.log(`Completed ${id}`);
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
