import { getStoredProject, isActive, mutateProject } from "../projects/repository";
import { matchesCodeReference } from "../projects/code-reference";
import { locateSelectedText } from "../projects/selection";
import type { SourceFile } from "../core/contracts";
import { newId } from "../storage/local";
import { queuedRun, runRequestSchema, type RunEvent, type RunRequest, type StoredRun } from "./contracts";

function findRun(runs: StoredRun[], id: string) {
  const run = runs.find((item) => item.id === id);
  if (!run) throw new Error("任务不存在。");
  return run;
}

function appendEvent(run: StoredRun, type: string, payload: RunEvent["payload"]) {
  run.events.push({ seq: (run.events.at(-1)?.seq ?? 0) + 1, type, payload });
}

export function getRun(projectId: string, id: string) {
  return findRun(getStoredProject(projectId).runs, id);
}

export function mutateRun<R>(projectId: string, id: string, update: (run: StoredRun) => R) {
  return mutateProject(projectId, (project) => update(findRun(project.runs, id)));
}

export function recordEvent(projectId: string, id: string, type: string, payload: RunEvent["payload"]) {
  return mutateRun(projectId, id, (run) => appendEvent(run, type, payload));
}

export function createRun(projectId: string, value: RunRequest) {
  const input = runRequestSchema.parse(value);
  return mutateProject(projectId, (project) => {
    const existing = project.runs.find((item) => item.input.requestId === input.requestId);
    if (existing) {
      if (JSON.stringify(existing.input) !== JSON.stringify(input)) throw new Error("请求 ID 已用于另一个变更。");
      return existing.id;
    }
    const head = project.versions[0];
    if (head.id !== input.baseVersionId) throw new Error("项目版本已变更，请刷新后重试。");
    if (project.runs.some(isActive)) throw new Error("项目正在处理另一个任务。");

    if (input.kind === "generate") {
      if (project.draft) throw new Error("请先应用或丢弃手工草稿，再提交需求。");
      const { selection, codeReference } = input;
      if (codeReference && (codeReference.versionId !== head.id || !matchesCodeReference(head.files, codeReference)))
        throw new Error("引用的代码与当前版本不符，请重新加入聊天。");
      if (selection && (selection.versionId !== head.id ||
        locateSelectedText(head.files, selection.elementId).text !== selection.text))
        throw new Error("目标文本已变更，请重新点选。");
    } else if (input.draftRevision !== undefined && (project.draft?.revision !== input.draftRevision ||
      JSON.stringify(project.draft.files) !== JSON.stringify(input.files))) {
      throw new Error("草稿版本已变更，请重新保存后应用。");
    }

    const run = queuedRun(input);
    project.runs.unshift(run);
    return run.id;
  });
}

export function failRun(projectId: string, id: string, code: string, message: string) {
  return mutateRun(projectId, id, (run) => {
    if (!isActive(run)) return;
    run.status = "failed";
    run.errorCode = code;
    run.errorMessage = message.slice(0, 1500);
    appendEvent(run, "failed", { message: run.errorMessage });
  });
}

export function commitRun(projectId: string, id: string, files: SourceFile[], summary: string, signal: AbortSignal) {
  return mutateProject(projectId, (project) => {
    signal.throwIfAborted();
    const run = findRun(project.runs, id);
    if (run.status !== "running" || project.versions[0].id !== run.input.baseVersionId)
      throw new Error("项目基线已变更，请重新提交。");
    const version = { id: newId(), summary, files, createdAt: new Date().toISOString() };
    project.versions.unshift(version);
    run.status = "succeeded";
    run.resultVersionId = version.id;
    run.summary = summary;
    appendEvent(run, "version_committed", { message: summary });
    if (run.input.kind === "edit" && project.draft?.revision === run.input.draftRevision) project.draft = null;
  });
}
