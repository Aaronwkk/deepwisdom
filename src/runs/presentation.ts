import type { RunEvent, RunView } from "./contracts";

const stageLabels: Record<string, readonly [string, string]> = {
  plan: ["正在梳理需求", "已梳理需求"],
  generate: ["正在实现需求", "已完成本轮修改"],
  review: ["正在检查改动", "已完成本轮审查"],
  build: ["正在构建项目", "已完成构建检查"],
  verify: ["正在检查浏览器预览", "已完成预览检查"],
  commit: ["正在保存版本", "已保存版本"],
};

export function summarizeRunProgress(events: RunEvent[]) {
  const steps: { seq: number; label: string }[] = [];
  let current = "正在准备项目";
  let toolLabel = "";
  for (const { seq, type, payload } of events) {
    if (type === "tool_started" && payload.toolName === "inspect_preview") {
      toolLabel = "正在检查浏览器预览";
    }
    if (type === "tool_started" && payload.toolName === "build_project") {
      toolLabel = "正在构建项目";
    }
    if (type === "tool_completed" || type === "tool_failed") toolLabel = "";
    if (type === "repair_requested") {
      current = "发现问题，正在修复";
      steps.push({ seq, label: "发现问题，安排修复" });
      continue;
    }
    if (type === "version_committed") {
      steps.push({ seq, label: stageLabels.commit[1] });
      continue;
    }
    const stage = payload.stage;
    if (!stage || !Object.hasOwn(stageLabels, stage)) continue;
    if (type === "stage_started") {
      current = stageLabels[stage][0];
      toolLabel = "";
    }
    if (type !== "stage_completed" || stage === "commit") continue;
    steps.push({ seq, label: stageLabels[stage][1] });
  }
  return { current: toolLabel || current, steps };
}

export function describeRunFailure(
  run: Pick<RunView, "errorCode" | "errorMessage">,
) {
  if (
    run.errorCode === "RUN_TIMEOUT" ||
    /operation was aborted due to timeout/i.test(run.errorMessage ?? "")
  ) {
    return "任务超时。当前预览可继续使用，可以重新提交需求。";
  }
  switch (run.errorCode) {
    case "WORKER_RESTARTED":
      return "任务执行中断，可以重新提交需求。";
    case "BASE_CONFLICT":
      return "项目版本已更新。刷新后基于当前版本继续修改。";
    case "AGENT_BUDGET_EXCEEDED":
      return "这次没有完成全部改动，可以先提交最重要的一项。";
    case "VALIDATION_FAILED":
      return "本次改动未通过检查，当前预览可继续使用。";
    case "MODEL_NOT_CONFIGURED":
      return "模型服务尚未配置。配置后即可重新提交需求。";
    case "MODEL_REQUEST_FAILED":
      return "模型服务暂时无法响应，可以稍后重试。";
    default:
      return "这次任务未完成，当前预览可继续使用。";
  }
}
