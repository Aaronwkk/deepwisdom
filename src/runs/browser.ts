import { configuredModel } from "../agent/model-settings";
import { getStoredProject } from "../projects/repository";
import { failRun, getRun, mutateRun } from "./repository";

const executions = new Map<string, { id: string; promise: Promise<void> }>();
const modelRunTimeoutMs = 12 * 60_000;
const localRunTimeoutMs = 4 * 60_000;

export function resumeRun(projectId: string): Promise<void> {
  const pending = getStoredProject(projectId).runs.find(({ status }) => status === "running" || status === "queued");
  if (!pending) return Promise.resolve();
  const existing = executions.get(projectId);
  if (existing) return existing.id === pending.id ? existing.promise
    : existing.promise.catch(() => {}).then(() => resumeRun(projectId));

  const id = pending.id;
  async function execute() {
    const run = getRun(projectId, id);
    if (run.status === "running") {
      await failRun(projectId, run.id, "INTERRUPTED", "页面关闭或刷新导致任务中断，请重新提交。");
    } else if (run.status === "queued") {
      try {
        const model = configuredModel();
        await mutateRun(projectId, run.id, (run) => { run.status = "running"; });
        const { executeRun } = await import("../agent/execute-run");
        const timeoutMs = run.kind === "generate" && model ? modelRunTimeoutMs : localRunTimeoutMs;
        await executeRun(projectId, run.id, AbortSignal.timeout(timeoutMs), model);
      } catch (error) {
        await failRun(projectId, run.id, "EXECUTION_FAILED", error instanceof Error ? error.message : "任务执行失败。");
        throw error;
      }
    }
  }

  const execution = (navigator.locks
    ? Promise.resolve(navigator.locks.request("atoms-studio:run:" + projectId, execute))
    : Promise.resolve().then(execute)).finally(() => {
    executions.delete(projectId);
  });
  executions.set(projectId, { id, promise: execution });
  return execution;
}
