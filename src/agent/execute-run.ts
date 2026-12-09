import type { VersionRef } from "../core/contracts";
import { failRun, recordEvent } from "../runs/repository";
import { loadRunContext } from "./context";
import { executeGraph } from "./graph";
import { AgentError } from "./model";

export async function executeRun(
  id: string,
  shutdown: AbortSignal,
  deadline: AbortSignal,
  workflowRef?: VersionRef,
): Promise<string | undefined> {
  try {
    const context = await loadRunContext(id, workflowRef);
    await recordEvent(id, "stage_completed", {
      stage: "context",
      message: "已固定模板、角色与 Skill 版本",
    });
    await executeGraph(context, AbortSignal.any([shutdown, deadline]));
  } catch (error) {
    const failure = deadline.aborted
      ? new AgentError("RUN_TIMEOUT", "任务达到执行时限。可以从已保存的版本重新提交。")
      : shutdown.aborted
        ? new AgentError("WORKER_RESTARTED", "任务执行被中断，请重新提交。")
        : error instanceof Error && error.name === "TimeoutError"
          ? new AgentError("RUN_TIMEOUT", "执行步骤超时。可以从已保存的版本重新提交。")
          : error;
    const code = failure instanceof AgentError ? failure.code : "EXECUTION_FAILED";
    const message = failure instanceof Error ? failure.message : "任务执行失败。";
    await failRun(id, code, message);
    return code;
  }
}
