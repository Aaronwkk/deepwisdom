import type { SourceFile, Template } from "../core/contracts";
import { queuedRun, runRequestSchema, type RunView, type StoredRun } from "../runs/contracts";
import { newId, localKeys, readLocal, updateLocal, watchLocal } from "../storage/local";

export interface DraftView {
  baseVersionId: string;
  revision: number;
  files: SourceFile[];
}

export interface VersionSummary {
  id: string;
  summary: string;
  createdAt: string;
}

export interface VersionView extends VersionSummary {
  files: SourceFile[];
}

export interface StoredProject {
  id: string;
  name: string;
  createdAt: string;
  template: Template;
  versions: VersionView[];
  draft: DraftView | null;
  runs: StoredRun[];
}

export interface ProjectView {
  id: string;
  name: string;
  template: Template;
  headVersionId: string;
  files: SourceFile[];
  draft: DraftView | null;
}

const projectPrefix = "project:";
const key = (id: string) => projectPrefix + id;

export function getStoredProject(id: string) {
  const project = readLocal<StoredProject>(key(id));
  if (!project) throw new Error("当前浏览器中找不到此项目。");
  return project;
}

export function getProject(id: string): ProjectView {
  const project = getStoredProject(id);
  const head = project.versions[0];
  return {
    id,
    name: project.name,
    template: project.template,
    headVersionId: head.id,
    files: head.files,
    draft: project.draft,
  };
}

export function listProjects() {
  return localKeys(projectPrefix)
    .flatMap((item) => {
      const project = readLocal<StoredProject>(item);
      return project ? [{ id: project.id, name: project.name, createdAt: project.createdAt }] : [];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function watchProjects(change: (id: string) => void) {
  return watchLocal(projectPrefix, (item) => change(item.slice(projectPrefix.length)));
}

export function createProject(request: string, template: Template) {
  const id = newId();
  const createdAt = new Date().toISOString();
  const baseline = { id: newId(), createdAt, summary: "已初始化项目工作区", files: template.files };
  const input = runRequestSchema.parse({
    kind: "generate", requestId: newId(), baseVersionId: baseline.id, request,
  });
  return updateLocal<StoredProject, string>(key(id), () => ({
    value: {
      id,
      name: request.slice(0, 40),
      createdAt,
      template,
      draft: null,
      runs: [queuedRun(input)],
      versions: [baseline],
    },
    result: id,
  }));
}

export function mutateProject<R>(id: string, mutate: (project: StoredProject) => R): Promise<R> {
  return updateLocal<StoredProject, R>(key(id), (project) => {
    if (!project) throw new Error("当前浏览器中找不到此项目。");
    return { value: project, result: mutate(project) };
  });
}

export function isActive(run: RunView) {
  return run.status === "queued" || run.status === "running";
}

export function deleteProject(id: string) {
  return updateLocal<StoredProject, void>(key(id), (project) => {
    if (project?.runs.some(isActive)) throw new Error("请等待当前任务结束后再删除项目。");
    return { value: undefined, result: undefined };
  });
}
