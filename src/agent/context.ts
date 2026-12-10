import type { ExecutionManifest, ModelConfiguration, Skill, VersionRef } from "../core/contracts";
import { roles, runners, workflows } from "../core/extensions";
import { routeSkills } from "../skills/router";
import { listSkills, requiredSkills } from "../catalog/admin";
import { getStoredProject } from "../projects/repository";
import { mutateRun } from "../runs/repository";
import { AgentError } from "./model";
import { designWorkflow, followupWorkflow } from "./roles";

export async function loadRunContext(projectId: string, runId: string, model?: ModelConfiguration, workflowRef?: VersionRef) {
  const project = getStoredProject(projectId);
  const run = project.runs.find((item) => item.id === runId);
  const baseline = project.versions[0];
  if (!run || run.status !== "running" || run.input.baseVersionId !== baseline.id)
    throw new AgentError("INVALID_RUN", "任务已结束或基线不可读取。");
  const { template } = project;
  const request = run.input;
  const runner = runners.resolve(template.runner);
  if (runner.stackId !== template.stackId) throw new Error("模板与运行器不兼容。");
  const requiresDesign = request.kind === "generate" &&
    (request.workflow === "design" ||
      (request.workflow === undefined && project.versions.length === 1 && !request.selection && !request.codeReference));
  const workflow = workflows.resolve(workflowRef ?? (requiresDesign ? designWorkflow : followupWorkflow));
  const preparation = workflow.preparation ?? (workflow.roles.plan ? [workflow.roles.plan] : []);
  const roleRefs = request.kind === "generate" && model ? [...preparation, workflow.roles.generate, workflow.roles.review] : [];
  const routed: Record<string, Skill[]> = {};
  const published = listSkills();
  const required = requiredSkills(template);
  for (const ref of roleRefs) {
    const role = roles.resolve(ref);
    routed[role.id] = routeSkills({ template, roleId: role.id, kind: request.kind, published, required });
  }
  const manifest: ExecutionManifest = {
    template: { id: template.id, version: template.version },
    runner: template.runner,
    workflow: { id: workflow.id, version: workflow.version },
    roles: Object.fromEntries(roleRefs.map((ref) => [
      ref.id, { role: ref, skills: routed[ref.id].map(({ id, version }) => ({ id, version })) },
    ])),
  };
  await mutateRun(projectId, runId, (run) => { run.manifest = manifest; });
  const recentChanges = project.versions.slice(0, 8).reverse().flatMap((version) => {
    const source = project.runs.find((item) => item.resultVersionId === version.id);
    return source ? [{
      versionId: version.id, request: source.input.kind === "generate" ? source.request.slice(0, 600) : null,
      summary: version.summary.slice(0, 600),
    }] : [];
  });
  return {
    runId, projectId, baseVersionId: baseline.id, request, template, runner, workflow,
    preparation, model, skills: routed, recentChanges,
    files: request.kind === "edit" ? request.files : baseline.files,
  };
}

export type RunContext = Awaited<ReturnType<typeof loadRunContext>>;
