"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ProjectFiles } from "./project-files";
import { ProjectDeleteDialog } from "./project-delete-dialog";
import { WorkspaceMenu } from "./workspace-menu";
import { RunDetails } from "./run-details";
import { isWritablePath } from "../projects/paths";
import {
  createProject, getProject, getStoredProject, isActive, listProjects, watchProjects,
  type ProjectView, type VersionSummary, type VersionView,
} from "../projects/repository";
import { discardDraft, saveDraft } from "../projects/drafts";
import { createRun } from "../runs/repository";
import { resumeRun } from "../runs/browser";
import type { StoredRun } from "../runs/contracts";
import { describeRunFailure, isModelAuthFailure } from "../runs/presentation";
import { runners } from "../core/extensions";
import { listTemplates } from "../catalog/admin";
import { discardArtifact } from "../preview/artifacts";
import { previewDocument } from "../preview/document";
import { newId } from "../storage/local";
import { configuredModel } from "../agent/model-settings";
import type { SourceFile, Template } from "../core/contracts";
import { codeReferenceSchema, type CodeLocation, type CodeReference } from "../projects/code-reference";

type ProjectSummary = { id: string; name: string };
const projectHref = (id: string) => `/projects/?id=${encodeURIComponent(id)}`;

export function ProjectStudio() {
  const id = useSearchParams().get("id");
  return <Studio key={id ?? "home"} projectId={id ?? undefined} />;
}

function TrashIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5" />
    </svg>
  );
}

export function Studio({ projectId }: { projectId?: string }) {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [deletionTarget, setDeletionTarget] = useState<ProjectSummary | null>(null);
  const [project, setProject] = useState<ProjectView | null>(null);
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [historicalVersion, setHistoricalVersion] = useState<VersionView | null>(null);
  const [versionError, setVersionError] = useState("");
  const [name, setName] = useState("");
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [codeOpened, setCodeOpened] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [runs, setRuns] = useState<StoredRun[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState("react-vite");
  const [modelEnabled, setModelEnabled] = useState(false);
  const [preview, setPreview] = useState<{ html: string; session: string; versionId: string }>();
  const [previewError, setPreviewError] = useState("");
  const [previewRevision, setPreviewRevision] = useState(0);
  const [request, setRequest] = useState("");
  const [codeReference, setCodeReference] = useState<CodeReference | null>(null);
  const [chatWidth, setChatWidth] = useState(380);
  const [chatVisible, setChatVisible] = useState(true);
  const [editFiles, setEditFiles] = useState<SourceFile[]>([]);
  const [draftRevision, setDraftRevision] = useState(0);
  const [draftNotice, setDraftNotice] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<{
    versionId: string;
    elementId: string;
    text: string;
  } | null>(null);
  const previewFrame = useRef<HTMLIFrameElement>(null);
  const runHistory = useRef<HTMLDivElement>(null);
  const followingProgress = useRef(true);
  const dirty = project
    ? JSON.stringify(editFiles) !==
      JSON.stringify(project.draft?.files ?? project.files)
    : false;
  const activeRun = runs.find(isActive);
  const headVersionId = project?.headVersionId;
  const viewingHistory = !!historicalVersion;
  const displayedVersionId = historicalVersion?.id ?? headVersionId;
  const displayedFiles = historicalVersion?.files ?? project?.files;
  const template = project?.template;
  const loadedVersion = useRef<string | undefined>(undefined);

  const handleError = useCallback((reason: unknown) => {
    setError(reason instanceof Error ? reason.message : "操作失败，请重试。");
  }, []);

  const loadProject = useCallback(() => {
    if (!projectId) return;
    const current = getProject(projectId);
    loadedVersion.current = current.headVersionId;
    setProject(current);
    setEditFiles(current.draft?.files ?? current.files);
    setDraftRevision(current.draft?.revision ?? 0);
    setDraftNotice("");
    setSelection(null);
    setCodeReference((reference) => reference?.versionId === current.headVersionId ? reference : null);
    setSelecting(false);
  }, [projectId]);

  useEffect(() => {
    function update(id?: string) {
      try {
        if (!id || id !== projectId) setProjects(listProjects());
        if (!projectId || (id && id !== projectId)) return;
        const current = getStoredProject(projectId);
        if (current.versions[0].id !== loadedVersion.current) loadProject();
        setVersions(current.versions);
        setRuns(current.runs);
      } catch (reason) {
        if (id && id === projectId) {
          setProject(null);
          setProjects(listProjects());
        }
        handleError(reason);
      }
    }
    update();
    try {
      setModelEnabled(!!configuredModel());
      const available = listTemplates();
      setTemplates(available);
      setTemplateId(available.find(({ id }) => id === "react-vite")?.id ?? available[0]?.id ?? "");
      if (projectId) resumeRun(projectId).catch(handleError);
    } catch (reason) { handleError(reason); }
    return watchProjects(update);
  }, [projectId, loadProject, handleError]);

  useEffect(() => {
    if (!template || !displayedVersionId || !displayedFiles) return;
    let active = true;
    const session = newId();
    setPreview(undefined);
    setPreviewError("");
    async function build() {
      const runner = runners.resolve(template!.runner);
      const result = await runner.build(template!, displayedFiles!);
      try {
        if (result.diagnostics.length) throw new Error(result.diagnostics[0].message);
        if (active) setPreview({
          html: previewDocument(result.artifactId, session),
          session,
          versionId: displayedVersionId!,
        });
      } finally {
        if (result.artifactId) await discardArtifact(result.artifactId);
      }
    }
    build().catch((reason: Error) => { if (active) setPreviewError(reason.message); });
    return () => { active = false; };
  }, [template, displayedVersionId, displayedFiles, previewRevision]);

  function openVersion(versionId: string) {
    if (!project) return;
    setVersionError("");
    setTab("preview");
    if (selecting) toggleSelection();
    setSelection(null);
    if (versionId === project.headVersionId) {
      setHistoricalVersion(null);
      return;
    }
    try {
      const version = getStoredProject(project.id).versions.find(({ id }) => id === versionId);
      if (!version) throw new Error("版本不存在。");
      setHistoricalVersion(version);
    } catch (reason) {
      setVersionError(reason instanceof Error ? reason.message : "读取版本失败。");
    }
  }

  useEffect(() => {
    if (!preview || !headVersionId || viewingHistory) return;
    function receive(event: MessageEvent) {
      if (
        event.source !== previewFrame.current?.contentWindow ||
        event.origin !== "null" || event.data?.sessionId !== preview!.session ||
        event.data?.type !== "atoms:element-selected"
      ) return;
      const { elementId, text } = event.data;
      if (typeof elementId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(elementId) ||
        typeof text !== "string" || text.length > 3000) return;
      setSelection({ versionId: headVersionId!, elementId, text });
      setSelecting(false);
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [preview, headVersionId, viewingHistory]);

  function toggleSelection() {
    if (!preview || viewingHistory) return;
    const enabled = !selecting;
    setSelecting(enabled);
    previewFrame.current?.contentWindow?.postMessage(
      { type: "atoms:selection-mode", sessionId: preview.session, enabled },
      "*",
    );
  }

  useEffect(() => {
    const history = runHistory.current;
    if (history && followingProgress.current) history.scrollTop = history.scrollHeight;
  }, [chatVisible, runs]);

  async function submitRequest(event: React.FormEvent) {
    event.preventDefault();
    if (!project || viewingHistory || busy || activeRun) return;
    if (dirty || draftRevision) {
      setError("请先应用或丢弃手工草稿。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await createRun(project.id, {
        kind: "generate", requestId: newId(), baseVersionId: project.headVersionId, request,
        ...(selection ? { selection } : {}),
        ...(codeReference ? { codeReference } : {}),
      });
      setRequest("");
      setCodeReference(null);
      void resumeRun(project.id).catch(handleError);
    } catch (reason) {
      handleError(reason);
    } finally {
      setBusy(false);
    }
  }

  function addCodeReference(location: CodeLocation) {
    if (!project) return;
    if (dirty || draftRevision) {
      setError("请先应用或丢弃手工草稿。");
      return;
    }
    const reference = codeReferenceSchema.safeParse({ ...location, versionId: project.headVersionId });
    if (!reference.success) {
      setError("请选择包含文字且不超过 12,000 字符的代码行。");
      return;
    }
    setError("");
    setCodeReference(reference.data);
    setChatVisible(true);
  }

  async function saveCurrentDraft(): Promise<number> {
    if (!project) throw new Error("项目尚未打开。");
    const saved = await saveDraft(project.id, project.headVersionId, draftRevision, editFiles);
    setDraftRevision(saved.revision);
    setProject({ ...project, draft: saved });
    setDraftNotice("草稿已保存");
    return saved.revision;
  }

  async function applyDraft() {
    if (!project) return;
    setBusy(true);
    setError("");
    setDraftNotice("");
    try {
      const revision =
        dirty || !draftRevision ? await saveCurrentDraft() : draftRevision;
      await createRun(project.id, {
        kind: "edit", requestId: newId(), baseVersionId: project.headVersionId,
        files: editFiles, draftRevision: revision,
      });
      void resumeRun(project.id).catch(handleError);
      setDraftNotice("正在验证，成功后更新预览");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "应用失败。");
    } finally {
      setBusy(false);
    }
  }

  async function discardChanges() {
    if (!project) return;
    setBusy(true);
    setError("");
    try {
      if (draftRevision)
        await discardDraft(project.id, project.headVersionId, draftRevision);
      setEditFiles(project.files);
      setDraftRevision(0);
      setProject({ ...project, draft: null });
      setDraftNotice("已丢弃草稿");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "操作失败。");
    } finally {
      setBusy(false);
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const selectedTemplate = templates.find(({ id }) => id === templateId);
      if (!selectedTemplate) throw new Error("请选择一个可用模板。");
      const input = name.trim();
      if (!input) return;
      const runner = runners.resolve(selectedTemplate.runner);
      const build = await runner.build(selectedTemplate, selectedTemplate.files);
      if (build.artifactId) await discardArtifact(build.artifactId);
      if (build.diagnostics.length) throw new Error(build.diagnostics[0].message);
      const createdId = await createProject(input, selectedTemplate);
      void resumeRun(createdId).catch(handleError);
      router.push(projectHref(createdId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "创建失败，请重试。");
      setBusy(false);
    }
  }

  return (
    <div className={projectId ? "studio is-editor" : "studio"}>
      {deletionTarget && (
        <ProjectDeleteDialog
          project={deletionTarget}
          onClose={() => setDeletionTarget(null)}
          onDeleted={(id) => {
            setProjects((previous) => previous.filter((item) => item.id !== id));
            if (id === projectId) router.replace("/");
          }}
        />
      )}
      <aside className="sidebar">
        <Link className="brand" href="/">
          <span className="brand-mark">a</span>atoms
          <span className="brand-suffix">studio</span>
        </Link>
        <p className="nav-label">工作空间</p>
        <nav aria-label="最近项目">
          {projects.map((item) => (
            <div className="project-row" key={item.id}>
              <Link
                className={projectId === item.id ? "project-link selected" : "project-link"}
                href={projectHref(item.id)}
              >
                <span className="project-icon">◫</span>
                <span>{item.name}</span>
              </Link>
              <button
                type="button"
                className="project-delete-button project-delete-icon"
                aria-label={`删除项目 ${item.name}`}
                onClick={() => setDeletionTarget(item)}
              >
                <TrashIcon />
              </button>
            </div>
          ))}
          {!projects.length && (
            <p className="nav-empty">你的项目会保存在这里</p>
          )}
        </nav>
      </aside>

      <main className="main">
        <header className="topbar">
          <span>
            {projectId && (
              <Link className="back-home" href="/" aria-label="返回项目列表">
                ‹
              </Link>
            )}
            {project?.name ?? "工作空间"}
            <span className="breadcrumb"> / {project ? "编辑器" : "概览"}</span>
          </span>
          <div className="workspace-actions">
            {projectId && (
              <>
                <Link className="subtle" href="/">＋ 创建项目</Link>
                <button
                  className="subtle"
                  onClick={() => setChatVisible(!chatVisible)}
                >
                  {chatVisible ? "收起对话" : "展开对话"}
                </button>
              </>
            )}
            <WorkspaceMenu />
          </div>
        </header>
        {error && (
          <div className="error-banner" role="alert">
            {error}
            <button onClick={() => window.location.reload()}>重新加载</button>
          </div>
        )}
        {!projectId ? (
          <section className="welcome">
            <p className="eyebrow">A SPACE FOR YOUR NEXT IDEA</p>
            <h1>给想法，一个开始。</h1>
            <p className="welcome-copy">
              {modelEnabled ? "描述你的需求，让 Agent 帮你完成开发与验证。" : "免配置体验待办清单构建、预览与源码编辑。项目会保存在当前浏览器。"}
            </p>
            <form className="create-card" onSubmit={create}>
              <label htmlFor="project-request">你想构建什么？</label>
              <textarea
                id="project-request"
                placeholder={modelEnabled ? "描述你想做的应用、页面或功能…" : "例如，构建一个待办清单"}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={12000}
                required
              />
              {!modelEnabled && templates.some(({ id }) => id === "react-vite") && (
                <button type="button" className="subtle" onClick={() => {
                  setName("构建一个待办清单");
                  setTemplateId("react-vite");
                }}>试用待办清单示例</button>
              )}
              {templates.length > 1 && (
                <label>
                  项目模板
                  <select value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
                    {templates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
              )}
              <div className="create-footer">
                <span className="build-mode" role="status">
                  {busy ? "正在初始化工作区…" : modelEnabled ? "DeepSeek · Agent 协作开发" : "浏览器本地演示"}
                </span>
                <button className="primary" disabled={busy || !name.trim() || !templateId}>
                  {busy ? "正在开始…" : "开始构建"} <span>↗</span>
                </button>
              </div>
            </form>
            {!!projects.length && (
              <section className="recent">
                <h2>最近项目</h2>
                <div className="recent-grid">
                  {projects.slice(0, 4).map((item) => (
                    <div className="recent-project" key={item.id}>
                      <Link href={projectHref(item.id)}>
                        <span>◫</span>
                        <strong>{item.name}</strong>
                        <span>打开项目 ↗</span>
                      </Link>
                      <button
                        type="button"
                        className="project-delete-button project-delete-icon"
                        aria-label={`删除项目 ${item.name}`}
                        onClick={() => setDeletionTarget(item)}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </section>
        ) : (
          <section className="editor-layout">
            {chatVisible && (
              <aside className="conversation" style={{ width: chatWidth }}>
                <p className="section-label">Agent 对话</p>
                <h1>一起完成这个项目</h1>
                <p className="project-description">
                  查看本次计划、实时进展和交付结果。
                </p>
                {project && (
                  <div className="activity">
                    <span className="activity-check">✓</span>
                    <div>
                      <strong>{project.template.name} 项目</strong>
                      <span className="saved-state"> · 已保存</span>
                    </div>
                  </div>
                )}
                <div
                  className="run-history"
                  ref={runHistory}
                  onScroll={({ currentTarget }) => {
                    followingProgress.current =
                      currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 48;
                  }}
                >
                  {[...runs].reverse().map((run) => (
                    <article className="run-card" key={run.id}>
                      <p className="run-request">{run.request}</p>
                      {run.status === "queued" && <p className="run-status" role="status">正在等待开始</p>}
                      <RunDetails
                        active={run.id === activeRun?.id}
                        events={run.events}
                      />
                      {run.status === "failed" && (
                        <div>
                          <p className="run-error">{describeRunFailure(run)}</p>
                          {isModelAuthFailure(run) && (
                            <Link href="/platform/model/" className="run-preview-link">打开模型与令牌设置 ↗</Link>
                          )}
                        </div>
                      )}
                      {run.status === "succeeded" && (
                        <div className="run-delivery">
                          <strong>已生成新版本</strong>
                          {run.summary && (
                            <p className="delivery-summary">
                              {run.summary.replaceAll("\\n", "\n")}
                            </p>
                          )}
                          {run.resultVersionId && (
                              <button
                                type="button"
                                className="run-preview-link"
                                onClick={() => {
                                  if (run.resultVersionId) void openVersion(run.resultVersionId);
                                }}
                              >
                                查看预览 ↗
                              </button>
                            )}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
                <form className="request-form" onSubmit={submitRequest}>
                  {codeReference && (
                    <div className="selection-chip">
                      <span title={codeReference.path}>
                        {codeReference.path}
                        {codeReference.lines && ` · 第 ${codeReference.lines.start}–${codeReference.lines.end} 行`}
                      </span>
                      <button type="button" aria-label="移除代码引用" onClick={() => setCodeReference(null)}>
                        ×
                      </button>
                    </div>
                  )}
                  {selection && (
                    <div className="selection-chip">
                      <span>已选中 · {selection.text}</span>
                      <button
                        type="button"
                        aria-label="清除选中元素"
                        onClick={() => setSelection(null)}
                      >
                        ×
                      </button>
                    </div>
                  )}
                  <label htmlFor="request">你想构建或修改什么？</label>
                  <textarea
                    id="request"
                    value={request}
                    onChange={(event) => setRequest(event.target.value)}
                    placeholder={modelEnabled ? "描述你的应用，或对当前版本提出修改…" : "例如，把标题改为「本周计划」"}
                    maxLength={12000}
                    required
                  />
                  <button
                    className="primary"
                    disabled={
                      !project || viewingHistory || busy || !!activeRun || !request.trim()
                    }
                  >
                    {activeRun ? "正在处理…" : "发送需求 ↗"}
                  </button>
                </form>
              </aside>
            )}
            {chatVisible && (
              <div
                className="panel-divider"
                role="separator"
                aria-label="调整对话区宽度"
                aria-orientation="vertical"
                tabIndex={0}
                onPointerDown={(event) =>
                  event.currentTarget.setPointerCapture(event.pointerId)
                }
                onPointerMove={(event) => {
                  if (event.buttons)
                    setChatWidth(
                      Math.max(
                        280,
                        Math.min(window.innerWidth * 0.55, event.clientX),
                      ),
                    );
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft")
                    setChatWidth((width) => Math.max(280, width - 20));
                  if (event.key === "ArrowRight")
                    setChatWidth((width) =>
                      Math.min(window.innerWidth * 0.55, width + 20),
                    );
                }}
              />
            )}
            <div className="editor-content">
              <div className="editor-toolbar">
                <div className="tabs" role="tablist" aria-label="项目视图">
                  <button
                    role="tab"
                    aria-selected={tab === "preview"}
                    className={tab === "preview" ? "active" : ""}
                    onClick={() => setTab("preview")}
                  >
                    ◉ Preview
                  </button>
                  <button
                    role="tab"
                    aria-selected={tab === "code"}
                    className={tab === "code" ? "active" : ""}
                    onClick={() => { if (selecting) toggleSelection(); setCodeOpened(true); setTab("code"); }}
                  >
                    〈〉 Code
                  </button>
                </div>
                {project && (
                  <div className="preview-actions">
                    {tab === "preview" && !viewingHistory && (
                      <button
                        className={
                          selecting ? "select-element active" : "select-element"
                        }
                        onClick={toggleSelection}
                        disabled={!!activeRun || !preview}
                      >
                        ⌖ {selecting ? "取消点选" : "点选文本"}
                      </button>
                    )}
                    <button
                      className="subtle"
                      disabled={dirty || viewingHistory}
                      onClick={() => {
                        try {
                          loadProject();
                          setPreviewRevision((revision) => revision + 1);
                        } catch (reason) { handleError(reason); }
                      }}
                    >
                      ↻ 刷新
                    </button>
                  </div>
                )}
              </div>
              {project && (
                <div className="version-toolbar">
                  <label>
                    版本历史
                    <select
                      value={historicalVersion?.id ?? project.headVersionId}
                      onChange={(event) => void openVersion(event.target.value)}
                    >
                      <option value={project.headVersionId}>当前版本</option>
                      {versions.map((version, index) =>
                        version.id === project.headVersionId ? null : (
                          <option key={version.id} value={version.id}>
                            版本 {versions.length - index} · {version.summary.slice(0, 32)}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  {versionError && <span role="alert">{versionError}</span>}
                  {viewingHistory && (
                    <>
                      <span>历史版本 · 只读</span>
                      <button type="button" className="subtle" onClick={() => void openVersion(project.headVersionId)}>
                        返回当前版本
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="project-delete-button"
                    onClick={() => setDeletionTarget(project)}
                  >
                    删除项目
                  </button>
                </div>
              )}
              {tab === "preview" && project && !preview && (
                <p className="editor-loading" role={previewError ? "alert" : "status"}>
                  {previewError || "正在构建预览…"}
                </p>
              )}
              {preview && preview.versionId === displayedVersionId && (
                <iframe
                  style={{ display: tab === "preview" ? "block" : "none" }}
                  ref={previewFrame}
                  title="应用预览"
                  className="preview-frame"
                  srcDoc={preview.html}
                  sandbox="allow-scripts allow-forms"
                  referrerPolicy="no-referrer"
                />
              )}
              {project && codeOpened && (
                <div className="code-workspace" style={{ display: tab === "code" && !viewingHistory ? "flex" : "none" }}>
                  <div className="draft-toolbar">
                    <span role="status">
                      {dirty
                        ? "有未保存的修改"
                        : draftRevision
                          ? "草稿已保存，尚未应用"
                          : draftNotice || "已与预览同步"}
                    </span>
                    <button
                      disabled={busy || !!activeRun || !dirty}
                      onClick={async () => {
                        setBusy(true);
                        setError("");
                        try {
                          await saveCurrentDraft();
                        } catch (reason) {
                          setError(
                            reason instanceof Error
                              ? reason.message
                              : "保存失败。",
                          );
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      保存草稿
                    </button>
                    <button
                      disabled={
                        busy || !!activeRun || (!dirty && !draftRevision)
                      }
                      onClick={discardChanges}
                    >
                      丢弃
                    </button>
                    <button
                      className="primary"
                      disabled={
                        busy || !!activeRun || (!dirty && !draftRevision)
                      }
                      onClick={applyDraft}
                    >
                      应用到预览
                    </button>
                  </div>
                  <ProjectFiles
                    projectId={project.id}
                    files={editFiles}
                    baseFiles={project.files}
                    writable={(path) => isWritablePath(project.template, path)}
                    disabled={!!activeRun}
                    onReference={viewingHistory || busy || activeRun ? undefined : addCodeReference}
                    onChange={(path, content) =>
                      setEditFiles((previous) =>
                        previous.map((file) =>
                          file.path === path ? { ...file, content } : file,
                        ),
                      )
                    }
                  />
                </div>
              )}
              {historicalVersion && tab === "code" && (
                <div className="code-workspace">
                  <ProjectFiles
                    key={historicalVersion.id}
                    projectId={historicalVersion.id}
                    files={historicalVersion.files}
                    baseFiles={historicalVersion.files}
                    writable={() => false}
                    disabled
                    onChange={() => {}}
                  />
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
