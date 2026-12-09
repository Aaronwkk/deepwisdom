import { randomUUID } from "node:crypto";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { roles } from "../core/extensions";
import type { AgentPlan, Diagnostic, FileChange, SourceFile, VerificationEvidence } from "../core/contracts";
import { roleOutputSchema } from "../core/contracts";
import { transaction } from "../db/client";
import { appendEvent, recordEvent } from "../runs/repository";
import { discardArtifact } from "../preview/artifacts";
import { inspectArtifact, verifyArtifact } from "../preview/verify";
import type { RunContext } from "./context";
import { AgentError } from "./model";
import { applySelectedText } from "../projects/selection";

const State = Annotation.Root({
  files: Annotation<SourceFile[]>(),
  summary: Annotation<string>(),
  diagnostics: Annotation<Diagnostic[]>(),
  repairs: Annotation<number>(),
  artifactId: Annotation<string>(),
  plan: Annotation<AgentPlan | undefined>(),
  verification: Annotation<VerificationEvidence | undefined>(),
  roleContext: Annotation<Record<string, unknown>>(),
});

export async function executeGraph(
  context: RunContext,
  signal: AbortSignal,
): Promise<void> {
  const artifacts = new Set<string>();
  const userRequest =
    context.request.kind === "generate" ? context.request.request : "";
  const selection =
    context.request.kind === "generate" ? context.request.selection : undefined;
  const codeReference =
    context.request.kind === "generate" ? context.request.codeReference : undefined;
  const request = selection
    ? `${userRequest}\nApply the requested edit only to the selected text element. Preserve all other elements and behavior. Selection: ${JSON.stringify(selection)}`
    : userRequest;
  let committedArtifact = "";
  async function stage<T>(
    name: string,
    action: (onModelCall: () => void) => Promise<T>,
    roleId?: string,
  ): Promise<T> {
    signal.throwIfAborted();
    await recordEvent(context.runId, "stage_started", {
      stage: name,
      roleId,
      message: stageLabel(name),
    });
    const start = performance.now();
    let modelCalls = 0;
    let result: T;
    try {
      result = await action(() => { modelCalls++; });
      if (name !== "commit") signal.throwIfAborted();
    } catch (error) {
      await recordEvent(context.runId, "stage_failed", {
        stage: name,
        roleId,
        durationMs: Math.round(performance.now() - start),
        modelCalls,
        message: `${stageLabel(name)}失败`,
      });
      throw error;
    }
    if (name !== "commit") {
      await recordEvent(context.runId, "stage_completed", {
        stage: name,
        roleId,
        durationMs: Math.round(performance.now() - start),
        modelCalls,
        message: `${stageLabel(name)}完成`,
      });
    }
    return result;
  }
  const graph = new StateGraph(State)
    .addNode("coordinate", async (state) => {
      let plan = state.plan;
      const roleContext = { ...state.roleContext };
      for (const ref of context.preparation) {
        const role = roles.resolve(ref);
        const result = await stage(role.capability === "plan" ? "plan" : "handoff", async (onModelCall) =>
          roleOutputSchema.parse(await role.invoke({
            request, template: context.template, files: context.files,
            model: role.model ?? context.model,
            onModelCall,
              skills: context.skills[role.id] ?? [], diagnostics: [], signal,
            plan, context: roleContext, recentChanges: context.recentChanges, codeReference,
            availableTools: roles.resolve(context.workflow.roles.generate).tools,
          })), role.id).catch(async (error: unknown) => {
            if (!plan || role.id !== "designer" || role.capability !== "context" ||
              !(error instanceof AgentError) || error.code !== "DESIGN_INVALID") throw error;
            signal.throwIfAborted();
            await recordEvent(context.runId, "design_skipped", {
              stage: "handoff",
              roleId: role.id,
              message: error.message,
            });
            return null;
          });
        if (!result) continue;
        if (result.kind === "plan") {
          const { title, steps, checks, deliverables } = result;
          plan = { title, steps, checks, deliverables };
          await recordEvent(context.runId, "plan_ready", {
            roleId: role.id,
            message: title + "\n" + steps.map((step, index) => (index + 1) + ". " + step).join("\n"),
            ...(deliverables ? { plan: { title, deliverables } } : {}),
          });
        } else if (result.kind === "context") {
          roleContext[role.id] = result.data;
          await recordEvent(context.runId, "handoff_completed", { roleId: role.id, message: result.summary });
        } else {
          throw new AgentError("INVALID_ROLE_OUTPUT", "准备角色应交付计划或结构化上下文。");
        }
      }
      return { plan, roleContext };
    })
    .addNode("generate", (state) =>
      stage(
        "generate",
        async (onModelCall) => {
          const role = roles.resolve(context.workflow.roles.generate);
          if (role.capability !== "generate")
            throw new Error("Generator capability mismatch");
          const result = roleOutputSchema.parse(
            await role.invoke({
              request,
              template: context.template,
              files: state.files,
              model: role.model ?? context.model,
              onModelCall,
              skills: context.skills[role.id],
              diagnostics: state.diagnostics,
              signal,
              plan: state.plan,
              recentChanges: context.recentChanges,
              codeReference,
              context: state.roleContext,
              emit: (event) =>
                recordEvent(context.runId, event.type, {
                  roleId: role.id,
                  message: event.message,
                  ...(event.toolName ? { toolName: event.toolName } : {}),
                  ...(event.details ? { details: event.details } : {}),
                  ...(event.progress ? { progress: event.progress } : {}),
                }),
            }),
          );
          if (result.kind !== "candidate")
            throw new AgentError(
              "INVALID_ROLE_OUTPUT",
              "生成角色未返回候选文件。",
            );
          return {
            files: selection
              ? applySelectedText(
                  context.files,
                  result.files,
                  selection.elementId,
                )
              : result.files,
            summary: selection ? "已更新选中的文本元素" : result.summary,
            verification: selection ? undefined : result.verification,
            diagnostics: [],
          };
        },
        context.workflow.roles.generate.id,
      ),
    )
    .addNode("review", (state) =>
      stage(
        "review",
        async (onModelCall) => {
          const role = roles.resolve(context.workflow.roles.review);
          if (role.capability !== "review")
            throw new Error("Reviewer capability mismatch");
          const result = roleOutputSchema.parse(
            await role.invoke({
              request,
              template: context.template,
              files: state.files,
              model: role.model ?? context.model,
              onModelCall,
              skills: context.skills[role.id],
              diagnostics: [],
              signal,
              plan: state.plan,
              changes: describeChanges(context.files, state.files),
              verification: state.verification,
              recentChanges: context.recentChanges,
              codeReference,
              context: state.roleContext,
            }),
          );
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
      stage("verify", async () => {
        if (!state.plan?.checks?.length) {
          return { diagnostics: await verifyArtifact(state.artifactId, signal) };
        }
        for (const check of state.plan.checks) {
          await recordEvent(context.runId, "acceptance_started", { message: check.description });
          const observation = await inspectArtifact(state.artifactId, signal, check.actions, check.viewport);
          if (observation.diagnostics.length) {
            await recordEvent(context.runId, "acceptance_failed", { message: check.description });
            return {
              diagnostics: observation.diagnostics.map((diagnostic) => ({
                ...diagnostic,
                message: `${check.description}：${diagnostic.message}`,
              })),
            };
          }
          await recordEvent(context.runId, "acceptance_passed", { message: check.description });
        }
        return { diagnostics: [] };
      }),
    )
    .addNode("repair", async (state) => {
      await recordEvent(context.runId, "repair_requested", {
        stage: "repair",
        attempt: state.repairs + 1,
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
          if (
            context.request.kind === "edit" &&
            context.request.draftRevision !== undefined
          ) {
            await client.query(
              "DELETE FROM drafts WHERE project_id = $1 AND revision = $2",
              [context.projectId, context.request.draftRevision],
            );
          }
        });
        committedArtifact = state.artifactId;
        return {};
      }),
    )
    .addConditionalEdges(START, () =>
      context.request.kind === "edit"
        ? "build"
        : context.preparation.length
          ? "coordinate"
          : "generate",
    )
    .addEdge("coordinate", "generate")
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
        plan: undefined,
        roleContext: {},
      },
      { signal, recursionLimit: 30 },
    );
  } finally {
    for (const id of artifacts) {
      if (id !== committedArtifact) await discardArtifact(id);
    }
  }
}

function describeChanges(base: SourceFile[], candidate: SourceFile[]): FileChange[] {
  const original = new Map(base.map(({ path, content }) => [path, content]));
  const changes: FileChange[] = [];
  for (const { path, content } of candidate) {
    if (!original.has(path)) changes.push({ path, kind: "added" });
    else if (original.get(path) !== content) changes.push({ path, kind: "modified" });
    original.delete(path);
  }
  for (const path of original.keys()) changes.push({ path, kind: "deleted" });
  return changes;
}

function stageLabel(stage: string): string {
  const labels: Record<string, string> = {
    plan: "制定任务计划",
    handoff: "协作角色处理任务",
    generate: "生成候选代码",
    review: "审查候选代码",
    build: "构建候选预览",
    verify: "验证预览",
    commit: "保存成功版本",
  };
  return labels[stage] ?? stage;
}
