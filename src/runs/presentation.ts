import type { RunEvent, RunView } from "./contracts";

const stageLabels: Record<string, string> = {
  context: "正在读取项目现状",
  plan: "正在梳理这次要完成的功能",
  handoff: "正在安排页面布局和使用流程",
  generate: "正在实现计划中的功能",
  review: "正在快速检查核心功能",
  build: "正在准备预览",
  verify: "正在试用页面，核对主要操作",
};

export function summarizeRunProgress(events: RunEvent[]) {
  const steps: { seq: number; label: string }[] = [];
  const reported = new Set<string>();
  let plan: RunEvent["payload"]["plan"];
  for (const { seq, type, payload } of events) {
    let label = "";
    switch (type) {
      case "plan_ready":
        plan = payload.plan ?? { title: payload.message.split("\n", 1)[0], deliverables: [] };
        break;
      case "plan_updated": {
        if (!payload.progress) break;
        const updates: string[] = [];
        for (const item of payload.progress.completed) {
          if (reported.has(item)) continue;
          reported.add(item);
          updates.push(`已完成 · ${item}`);
        }
        if (payload.progress.next) updates.push(`接下来 · ${payload.progress.next}`);
        label = updates.join("\n");
        break;
      }
      case "stage_started":
        if (payload.stage && Object.hasOwn(stageLabels, payload.stage))
          label = stageLabels[payload.stage];
        break;
      case "acceptance_started":
        label = `正在验证 · ${payload.message}`;
        break;
      case "acceptance_passed":
        label = `已通过 · ${payload.message}`;
        break;
      case "acceptance_failed":
        label = `需要调整 · ${payload.message}`;
        break;
      case "repair_requested":
        label = "发现需要调整的地方，正在修正";
        break;
      case "design_skipped":
        label = "页面布局将按本次功能计划继续制作";
        break;
      case "review_timed_out":
      case "review_unavailable":
        label = payload.message;
        break;
      case "review_note":
        label = `审查建议 · ${payload.message}`;
        break;
      case "version_committed":
        label = "新版本已保存，可以查看预览";
        break;
    }
    if (label && steps.at(-1)?.label !== label) steps.push({ seq, label });
  }
  return { plan, steps };
}

type RunFailure = Pick<RunView, "errorCode" | "errorMessage">;

export function isModelAuthFailure(run: RunFailure) {
  return run.errorCode === "MODEL_AUTH_FAILED" || (
    run.errorCode === "MODEL_REQUEST_FAILED" &&
    /^(?:模型工具调用|审查模型)请求失败（HTTP 401）/.test(run.errorMessage ?? "")
  );
}

export function describeRunFailure(run: RunFailure) {
  if (isModelAuthFailure(run)) {
    return "DeepSeek 拒绝了当前 API 令牌。请更换令牌后重新提交，或清除令牌使用本地演示。";
  }
  if (
    run.errorCode === "RUN_TIMEOUT" ||
    /operation was aborted due to timeout/i.test(run.errorMessage ?? "")
  ) {
    return "任务超时。当前预览可继续使用，可以重新提交需求。";
  }
  switch (run.errorCode) {
    case "RUN_DEADLINE_EXCEEDED":
    case "STAGE_TIMEOUT":
      return `${run.errorMessage ?? "任务执行超时。"} 当前预览可继续使用，可以重新提交需求。`;
    case "INTERRUPTED":
      return "任务执行中断，可以重新提交需求。";
    case "BASE_CONFLICT":
      return "项目版本已更新。刷新后基于当前版本继续修改。";
    case "AGENT_BUDGET_EXCEEDED":
      return "这次没有完成全部改动，可以先提交最重要的一项。";
    case "VALIDATION_FAILED":
      return run.errorMessage ?? "本次改动未通过检查，当前预览可继续使用。";
    case "DEMO_REQUEST_UNSUPPORTED":
      return run.errorMessage ?? "可输入待办清单示例，或把标题改为「新标题」。";
    case "DESIGN_INVALID":
      return "这次在安排页面布局时中断，可以重新提交需求。";
    case "MODEL_NOT_CONFIGURED":
      return "模型服务尚未配置。配置后即可重新提交需求。";
    case "MODEL_REQUEST_FAILED":
      return run.errorMessage ?? "模型服务暂时无法响应，可以稍后重试。";
    default:
      return run.errorMessage ?? "这次任务未完成，当前预览可继续使用。";
  }
}
