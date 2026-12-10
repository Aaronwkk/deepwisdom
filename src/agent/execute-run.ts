import { commitRun, failRun, getRun, recordEvent } from "../runs/repository";
import { loadRunContext } from "./context";
import { AgentError } from "./model";
import { demoCandidate } from "./demo";
import { discardArtifact } from "../preview/artifacts";
import { inspectArtifact, verifyArtifact } from "../preview/verify";
import type { ModelConfiguration } from "../core/contracts";

export async function executeRun(projectId: string, id: string, signal: AbortSignal, model?: ModelConfiguration) {
  const emit = (type: string, message: string, stage?: string) => recordEvent(projectId, id, type, { message, stage });
  try {
    const context = await loadRunContext(projectId, id, model);
    if (model || context.request.kind === "edit") {
      const { executeGraph } = await import("./graph");
      await executeGraph(context, signal);
      return;
    }

    await emit("stage_started", "准备本地演示", "generate");
    const result = demoCandidate(context);
    await emit("stage_started", "构建候选预览", "build");
    const build = await context.runner.build(context.template, result.files);
    try {
      if (build.diagnostics.length) throw new AgentError("VALIDATION_FAILED", build.diagnostics[0].message);
      await emit("stage_started", "验证预览", "verify");
      const diagnostics = result.initial
        ? (await inspectArtifact(build.artifactId, signal, [
            { kind: "fill", label: "新任务", value: "体验添加任务" },
            { kind: "click", role: "button", name: "添加任务" },
            { kind: "expect_text", text: "体验添加任务" },
          ])).diagnostics
        : await verifyArtifact(build.artifactId, signal);
      if (diagnostics.length) throw new AgentError("VALIDATION_FAILED", diagnostics[0].message);
      await commitRun(projectId, id, result.files, result.summary, signal);
    } finally {
      if (build.artifactId) await discardArtifact(build.artifactId);
    }
  } catch (error) {
    if (signal.aborted) {
      const stage = getRun(projectId, id).events.findLast((event) => event.type === "stage_started");
      const detail = stage?.payload.message;
      await failRun(projectId, id, "RUN_DEADLINE_EXCEEDED", detail
        ? `任务总时限已到，停止于「${detail}」。`
        : "任务总时限已到，可以重新提交需求。");
      return;
    }
    const code = error instanceof AgentError ? error.code
      : error instanceof Error && error.name === "TimeoutError" ? "STAGE_TIMEOUT" : "EXECUTION_FAILED";
    const message = code === "STAGE_TIMEOUT" && !(error instanceof AgentError)
      ? "预览验证响应超时。" : error instanceof Error ? error.message : "任务执行失败。";
    await failRun(projectId, id, code, message);
  }
}
