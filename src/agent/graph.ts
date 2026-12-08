import { randomUUID } from "node:crypto";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { roles } from "../core/extensions";
import type { Diagnostic, SourceFile } from "../core/contracts";
import { transaction } from "../db/client";
import { appendEvent, recordEvent } from "../runs/repository";
import { discardArtifact } from "../preview/artifacts";
import { verifyArtifact } from "../preview/verify";
import type { RunContext } from "./context";
import { AgentError } from "./model";

const State = Annotation.Root({
  files: Annotation<SourceFile[]>(),
  summary: Annotation<string>(),
  diagnostics: Annotation<Diagnostic[]>(),
  repairs: Annotation<number>(),
  artifactId: Annotation<string>(),
});

export async function executeGraph(
  context: RunContext,
  signal: AbortSignal,
): Promise<void> {
  const artifacts = new Set<string>();
  let committedArtifact = "";
  async function stage<T>(
    name: string,
    action: () => Promise<T>,
    roleId?: string,
  ): Promise<T> {
    signal.throwIfAborted();
    await recordEvent(context.runId, "stage_started", {
      stage: name,
      roleId,
      message: stageLabel(name),
    });
    const result = await action();
    signal.throwIfAborted();
    if (name !== "commit") {
      await recordEvent(context.runId, "stage_completed", {
        stage: name,
        roleId,
        message: `${stageLabel(name)}完成`,
      });
    }
    return result;
  }
  const graph = new StateGraph(State)
    .addNode("generate", (state) =>
      stage(
        "generate",
        async () => {
          const role = roles.resolve(context.workflow.roles.generate);
          if (role.capability !== "generate")
            throw new Error("Generator capability mismatch");
          const result = await role.invoke({
            request:
              context.request.kind === "generate"
                ? context.request.request
                : "",
            template: context.template,
            files: state.files,
            skills: context.skills[role.id],
            diagnostics: state.diagnostics,
            signal,
          });
          if (result.kind !== "candidate")
            throw new AgentError(
              "INVALID_ROLE_OUTPUT",
              "生成角色未返回候选文件。",
            );
          return {
            files: result.files,
            summary: result.summary,
            diagnostics: [],
          };
        },
        context.workflow.roles.generate.id,
      ),
    )
    .addNode("review", (state) =>
      stage(
        "review",
        async () => {
          const role = roles.resolve(context.workflow.roles.review);
          if (role.capability !== "review")
            throw new Error("Reviewer capability mismatch");
          const result = await role.invoke({
            request:
              context.request.kind === "generate"
                ? context.request.request
                : "",
            template: context.template,
            files: state.files,
            skills: context.skills[role.id],
            diagnostics: [],
            signal,
          });
          if (result.kind !== "review")
            throw new AgentError(
              "INVALID_ROLE_OUTPUT",
              "审查角色未返回审查结论。",
            );
          return { diagnostics: result.approved ? [] : result.diagnostics };
        },
        context.workflow.roles.review.id,
      ),
    )
    .addNode("build", (state) =>
      stage("build", async () => {
        const result = await context.runner.build(
          context.template,
          state.files,
        );
        if (result.artifactId) artifacts.add(result.artifactId);
        return {
          artifactId: result.artifactId,
          diagnostics: result.diagnostics,
        };
      }),
    )
    .addNode("verify", (state) =>
      stage("verify", async () => ({
        diagnostics: await verifyArtifact(state.artifactId, signal),
      })),
    )
    .addNode("repair", async (state) => {
      await recordEvent(context.runId, "repair_requested", {
        stage: "repair",
        message: state.diagnostics.map((item) => item.message).join("\n"),
      });
      return { repairs: state.repairs + 1 };
    })
    .addNode("fail", (state) => {
      throw new AgentError(
        "VALIDATION_FAILED",
        state.diagnostics.map((item) => item.message).join("\n") ||
          "验证失败。",
      );
    })
    .addNode("commit", (state) =>
      stage("commit", async () => {
        await transaction(async (client) => {
          const run = await client.query(
            "SELECT status FROM runs WHERE id = $1 FOR UPDATE",
            [context.runId],
          );
          if (run.rows[0]?.status !== "running")
            throw new AgentError("INVALID_RUN", "任务已结束。");
          const baseline = await client.query(
            "SELECT head_version_id IS NOT DISTINCT FROM $2::uuid AS current FROM projects WHERE id = $1 FOR UPDATE",
            [context.projectId, context.baseVersionId],
          );
          if (!baseline.rows[0]?.current)
            throw new AgentError(
              "BASE_CONFLICT",
              "项目基线已变更，请重新提交。",
            );
          signal.throwIfAborted();
          const id = randomUUID();
          await client.query(
            `INSERT INTO versions(id, project_id, parent_id, source_run_id, source_files, artifact_id, template_id, template_version, summary)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              id,
              context.projectId,
              context.baseVersionId,
              context.runId,
              JSON.stringify(state.files),
              state.artifactId,
              context.template.id,
              context.template.version,
              state.summary,
            ],
          );
          await client.query(
            "UPDATE projects SET head_version_id = $2 WHERE id = $1",
            [context.projectId, id],
          );
          await client.query(
            "UPDATE runs SET status = 'succeeded', result_version_id = $2, updated_at = now() WHERE id = $1",
            [context.runId, id],
          );
          await appendEvent(client, context.runId, "version_committed", {
            message: state.summary,
          });
        });
        committedArtifact = state.artifactId;
        return {};
      }),
    )
    .addConditionalEdges(START, () =>
      context.request.kind === "edit" ? "build" : "generate",
    )
    .addEdge("generate", "review")
    .addConditionalEdges("review", (state) =>
      state.diagnostics.length ? retryTarget(state.repairs) : "build",
    )
    .addConditionalEdges("build", (state) =>
      state.diagnostics.length ? retryTarget(state.repairs) : "verify",
    )
    .addConditionalEdges("verify", (state) =>
      state.diagnostics.length ? retryTarget(state.repairs) : "commit",
    )
    .addEdge("repair", "generate")
    .addEdge("commit", END)
    .addEdge("fail", END)
    .compile();

  function retryTarget(repairs: number): "repair" | "fail" {
    return context.request.kind === "generate" &&
      repairs < context.workflow.maxRepairs
      ? "repair"
      : "fail";
  }
  try {
    await graph.invoke(
      {
        files: context.files,
        summary: "应用手工修改",
        diagnostics: [],
        repairs: 0,
        artifactId: "",
      },
      { signal, recursionLimit: 30 },
    );
  } finally {
    for (const id of artifacts) {
      if (id !== committedArtifact) await discardArtifact(id);
    }
  }
}

function stageLabel(stage: string): string {
  const labels: Record<string, string> = {
    generate: "生成候选代码",
    review: "审查候选代码",
    build: "构建候选预览",
    verify: "验证预览",
    commit: "保存成功版本",
  };
  return labels[stage] ?? stage;
}
