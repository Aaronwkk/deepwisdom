import type { SourceFile } from "../core/contracts";
import { validateFiles } from "../preview/static-runner";
import { isActive, mutateProject, type DraftView } from "./repository";

export function saveDraft(projectId: string, baseVersionId: string, revision: number, files: SourceFile[]) {
  return mutateProject(projectId, (project) => {
    if (project.versions[0].id !== baseVersionId) throw new Error("项目基线已变更，请刷新。");
    if (project.runs.some(isActive)) throw new Error("任务运行中，请稍后编辑。");
    if ((project.draft?.revision ?? 0) !== revision) throw new Error("草稿已在其他页面修改，请刷新。");
    const diagnostics = validateFiles(project.template, files);
    if (diagnostics.length) throw new Error(diagnostics[0].message);
    const draft: DraftView = { baseVersionId, revision: revision + 1, files };
    project.draft = draft;
    return draft;
  });
}

export function discardDraft(projectId: string, baseVersionId: string, revision: number) {
  return mutateProject(projectId, (project) => {
    if (project.runs.some(isActive)) throw new Error("请等待当前任务结束。");
    if (project.versions[0].id !== baseVersionId || (project.draft?.revision ?? 0) !== revision)
      throw new Error("草稿版本已变更，请刷新。");
    project.draft = null;
  });
}
