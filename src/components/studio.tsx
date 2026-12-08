"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ProjectView } from "../projects/repository";
import type { RunEvent, RunView } from "../runs/contracts";

type TemplateOption = { id: string; name: string; description: string };
type ProjectSummary = { id: string; name: string };

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "请求失败，请重试。");
  return body as T;
}

export function Studio({ projectId }: { projectId?: string }) {
  const router = useRouter();
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<ProjectView | null>(null);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("static-web");
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [filePath, setFilePath] = useState("index.html");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [runs, setRuns] = useState<RunView[]>([]);
  const [request, setRequest] = useState("");
  const [events, setEvents] = useState<RunEvent[]>([]);
  const activeRun = runs.find(
    (run) => run.status === "queued" || run.status === "running",
  );

  const loadRuns = useCallback(async () => {
    if (!projectId) return;
    setRuns(
      await fetch(`/api/projects/${projectId}/runs`).then(
        readResponse<RunView[]>,
      ),
    );
  }, [projectId]);

  const loadProject = useCallback(async () => {
    if (!projectId) return;
    const current = await fetch(`/api/projects/${projectId}`).then(
      readResponse<ProjectView>,
    );
    setProject(current);
  }, [projectId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/templates").then(readResponse<TemplateOption[]>),
      fetch("/api/projects").then(readResponse<ProjectSummary[]>),
    ])
      .then(([options, recent]) => {
        if (!active) return;
        setTemplates(options);
        setProjects(recent);
        if (options.length) setTemplateId(options[0].id);
      })
      .catch((reason: Error) => {
        if (active) setError(reason.message);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    loadProject().catch((reason: Error) => setError(reason.message));
    loadRuns().catch((reason: Error) => setError(reason.message));
  }, [loadProject, loadRuns]);

  useEffect(() => {
    if (!activeRun) return;
    setEvents([]);
    const source = new EventSource(`/api/runs/${activeRun.id}/events`);
    function onEvent(raw: Event) {
      const event = raw as MessageEvent<string>;
      const seq = Number(event.lastEventId);
      const payload = JSON.parse(event.data) as RunEvent["payload"];
      setEvents((previous) =>
        previous.some((item) => item.seq === seq)
          ? previous
          : [...previous, { seq, type: event.type, payload }],
      );
      if (event.type === "version_committed" || event.type === "failed") {
        source.close();
        Promise.all([loadProject(), loadRuns()]).catch((reason: Error) =>
          setError(reason.message),
        );
      }
    }
    for (const type of [
      "queued",
      "stage_started",
      "stage_completed",
      "repair_requested",
      "version_committed",
      "failed",
    ]) {
      source.addEventListener(type, onEvent);
    }
    return () => source.close();
  }, [activeRun?.id, loadProject, loadRuns]);

  async function submitRequest(event: React.FormEvent) {
    event.preventDefault();
    if (!project) return;
    setBusy(true);
    setError("");
    try {
      await fetch(`/api/projects/${project.id}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "generate",
          requestId: crypto.randomUUID(),
          baseVersionId: project.headVersionId,
          request,
        }),
      }).then(readResponse<{ runId: string }>);
      setRequest("");
      await loadRuns();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "提交失败。");
    } finally {
      setBusy(false);
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { projectId: createdId } = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), templateId }),
      }).then(readResponse<{ projectId: string }>);
      router.push(`/projects/${createdId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "创建失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="studio">
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="brand-mark">a</span>atoms
          <span className="brand-suffix">studio</span>
        </a>
        <a className="new-project" href="/">
          <span>＋</span> 创建项目
        </a>
        <p className="nav-label">工作空间</p>
        <nav aria-label="最近项目">
          {projects.map((item) => (
            <a
              className={
                projectId === item.id ? "project-link selected" : "project-link"
              }
              href={`/projects/${item.id}`}
              key={item.id}
            >
              <span className="project-icon">◫</span>
              <span>{item.name}</span>
            </a>
          ))}
          {!projects.length && (
            <p className="nav-empty">你的项目会保存在这里</p>
          )}
        </nav>
        <div className="sidebar-footer">
          <span className="avatar">我</span>
          <div>
            个人工作空间<small>让想法开始生长</small>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <span>
            {project?.name ?? "工作空间"}
            <span className="breadcrumb"> / {project ? "编辑器" : "概览"}</span>
          </span>
          <span className="workspace-label">Atoms Studio</span>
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
            <p className="welcome-copy">选一个起点，构建属于你的应用。</p>
            <form className="create-card" onSubmit={create}>
              <label htmlFor="project-name">项目名称</label>
              <input
                id="project-name"
                autoComplete="off"
                placeholder="例如 我的求职看板"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={100}
                required
              />
              <div className="create-footer">
                <label className="template-select">
                  <span>模板</span>
                  <select
                    aria-label="项目模板"
                    value={templateId}
                    onChange={(event) => setTemplateId(event.target.value)}
                  >
                    {templates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="primary"
                  disabled={busy || !templates.length || !name.trim()}
                >
                  {busy ? "正在创建…" : "创建项目"} <span>↗</span>
                </button>
              </div>
            </form>
            <div className="template-info">
              <span className="template-glyph">◫</span>
              <div>
                <h2>
                  {templates.find((template) => template.id === templateId)
                    ?.name ?? "项目模板"}
                </h2>
                <p>
                  {templates.find((template) => template.id === templateId)
                    ?.description ?? "从模板开始，逐步完善你的应用。"}
                </p>
              </div>
            </div>
            {!!projects.length && (
              <section className="recent">
                <h2>最近项目</h2>
                <div className="recent-grid">
                  {projects.slice(0, 4).map((item) => (
                    <a href={`/projects/${item.id}`} key={item.id}>
                      <span>◫</span>
                      <strong>{item.name}</strong>
                      <span>打开项目 ↗</span>
                    </a>
                  ))}
                </div>
              </section>
            )}
          </section>
        ) : (
          <section className="editor-layout">
            <aside className="conversation">
              <p className="section-label">项目</p>
              <h1>{project?.name ?? "正在打开…"}</h1>
              <p className="project-description">
                每一个版本，都是想法向前的一步。
              </p>
              {project && (
                <div className="activity">
                  <span className="activity-check">✓</span>
                  <div>
                    <strong>{project.summary}</strong>
                    <p>{project.templateName}</p>
                    <span className="saved-state">已保存</span>
                  </div>
                </div>
              )}
              <div className="run-history" aria-live="polite">
                {[...runs].reverse().map((run) => (
                  <article className="run-card" key={run.id}>
                    <p className="run-request">{run.request}</p>
                    <p
                      className={
                        run.status === "failed"
                          ? "run-status failed"
                          : "run-status"
                      }
                    >
                      {
                        {
                          queued: "等待执行",
                          running: "正在构建",
                          succeeded: "已交付新版本",
                          failed: "任务失败，可重新提交",
                        }[run.status]
                      }
                    </p>
                  </article>
                ))}
                {!!events.length && (
                  <ol className="run-events">
                    {events
                      .filter((event) => event.type !== "stage_completed")
                      .map((event) => (
                        <li key={event.seq}>
                          <span>{event.payload.roleId}</span>
                          {event.payload.message}
                        </li>
                      ))}
                  </ol>
                )}
              </div>
              <form className="request-form" onSubmit={submitRequest}>
                <label htmlFor="request">你想构建或修改什么？</label>
                <textarea
                  id="request"
                  value={request}
                  onChange={(event) => setRequest(event.target.value)}
                  placeholder="描述你的应用，或对当前版本提出修改…"
                  maxLength={12000}
                  required
                />
                <button
                  className="primary"
                  disabled={!project || busy || !!activeRun || !request.trim()}
                >
                  {activeRun ? "正在处理…" : "发送需求 ↗"}
                </button>
              </form>
            </aside>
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
                    onClick={() => setTab("code")}
                  >
                    〈〉 Code
                  </button>
                </div>
                {project && (
                  <button
                    className="subtle"
                    onClick={() =>
                      loadProject().catch((reason: Error) =>
                        setError(reason.message),
                      )
                    }
                  >
                    ↻ 刷新
                  </button>
                )}
              </div>
              {project && tab === "preview" && (
                <iframe
                  title="应用预览"
                  className="preview-frame"
                  src={project.previewUrl}
                  sandbox="allow-scripts allow-forms"
                  referrerPolicy="no-referrer"
                />
              )}
              {project && tab === "code" && (
                <div className="source-panel">
                  <nav aria-label="项目文件">
                    {project.files.map((file) => (
                      <button
                        key={file.path}
                        className={filePath === file.path ? "active" : ""}
                        onClick={() => setFilePath(file.path)}
                      >
                        {file.path}
                      </button>
                    ))}
                  </nav>
                  <pre>
                    <code>
                      {
                        project.files.find((file) => file.path === filePath)
                          ?.content
                      }
                    </code>
                  </pre>
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
