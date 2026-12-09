"use client";

import { useCallback, useEffect, useState } from "react";
import type { Skill, Template } from "../core/contracts";

type Kind = "skills" | "templates";
type Entry = {
  id: string;
  draft: Skill | Template;
  revision: number;
  publishedVersion: number | null;
  enabled: boolean;
  versions: number[];
};

const newSkill: Skill = {
  id: "",
  version: 1,
  name: "",
  description: "",
  body: "",
  stackIds: ["static"],
  roleIds: ["reviewer"],
  taskKinds: ["generate", "edit"],
};
const newTemplate: Template = {
  id: "",
  version: 1,
  name: "",
  description: "",
  stackId: "static",
  runner: { id: "static", version: 1 },
  writablePaths: ["index.html", "styles.css", "app.js"],
  requiredSkills: [],
  files: [
    {
      path: "index.html",
      content:
        '<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><h1>新的起点</h1><script src="app.js"></script></body></html>',
    },
    { path: "styles.css", content: "body { font-family: system-ui; }" },
    { path: "app.js", content: "" },
  ],
};

async function api(path: string, body?: unknown) {
  const response = await fetch(
    path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "操作失败。");
  return data;
}

export function Admin({ platformSkills = false }: { platformSkills?: boolean }) {
  const [kind, setKind] = useState<Kind>("skills");
  const endpoint = platformSkills ? "/api/platform/skills" : `/api/admin/${kind}`;
  const [items, setItems] = useState<Entry[]>([]);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [draft, setDraft] = useState<Skill | Template>(newSkill);
  const [advanced, setAdvanced] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("enabled");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [importUrl, setImportUrl] = useState("");
  const [publishedPreview, setPublishedPreview] = useState<unknown>(null);
  const load = useCallback(async () => {
    const data = (await api(endpoint)) as Entry[];
    setItems(data);
    return data;
  }, [endpoint]);
  function choose(item: Entry | null) {
    const definition =
      item?.draft ?? (kind === "skills" ? newSkill : newTemplate);
    setSelected(item);
    setPublishedPreview(null);
    setDraft(structuredClone(definition));
    if ("files" in definition)
      setAdvanced(
        JSON.stringify(
          {
            runner: definition.runner,
            writablePaths: definition.writablePaths,
            requiredSkills: definition.requiredSkills,
            files: definition.files,
          },
          null,
          2,
        ),
      );
    setError("");
    setNotice("");
  }
  useEffect(() => {
    setSelected(null);
    setDraft(kind === "skills" ? newSkill : newTemplate);
    setAdvanced(
      kind === "templates"
        ? JSON.stringify(
            {
              runner: newTemplate.runner,
              writablePaths: newTemplate.writablePaths,
              requiredSkills: newTemplate.requiredSkills,
              files: newTemplate.files,
            },
            null,
            2,
          )
        : "",
    );
    load().catch((reason: Error) => setError(reason.message));
  }, [kind, load]);

  async function importSkill(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const imported = (await api("/api/platform/skill-import", { url: importUrl })) as Skill;
      const existing = items.find(({ draft }) =>
        "body" in draft && draft.source?.repository === imported.source?.repository &&
        draft.source?.path === imported.source?.path,
      );
      choose(existing ?? null);
      const existingDraft = existing?.draft;
      setDraft(existingDraft && "body" in existingDraft ? {
        ...existingDraft,
        name: imported.name,
        description: imported.description,
        body: imported.body,
        source: imported.source,
      } : imported);
      setNotice("已载入 GitHub 内容。确认适用范围后保存草稿。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "导入失败。");
    } finally {
      setBusy(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const definition =
        kind === "templates"
          ? {
              ...draft,
              ...JSON.parse(advanced),
              id: draft.id,
              version: draft.version,
              name: draft.name,
              description: draft.description,
              stackId: (draft as Template).stackId,
            }
          : draft;
      await api(endpoint, {
        revision: selected?.revision ?? 0,
        definition,
      });
      const data = await load();
      choose(data.find((item) => item.id === draft.id) ?? null);
      setNotice("草稿已保存");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存失败。");
    } finally {
      setBusy(false);
    }
  }
  async function action(action: string, version?: number) {
    if (!selected) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`${endpoint}/${encodeURIComponent(selected.id)}`, {
        revision: selected.revision,
        action,
        version,
      });
      const data = await load();
      choose(data.find((item) => item.id === selected.id) ?? null);
      setNotice(
        (
          {
            publish: "新版本已发布",
            disable: "已停用",
            enable: "已启用",
            restore: "已恢复发布版本",
          } as Record<string, string>
        )[action],
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "操作失败。");
    } finally {
      setBusy(false);
    }
  }
  const filtered = items.filter(
    (item) =>
      JSON.stringify(item.draft).toLowerCase().includes(query.toLowerCase()) &&
      (status === "all" ||
        (status === "enabled" ? item.enabled : !item.enabled)),
  );
  return (
    <main className="admin-page">
      <header className="admin-header">
        <div>
          <a href="/">← 工作空间</a>
          <h1>{platformSkills ? "平台 Skills" : "管理空间"}</h1>
          <p>{platformSkills ? "管理供各项目 Agent 使用的 Skill 和版本。" : "维护应用构建所需的技能与模板。"}</p>
        </div>
        {!platformSkills && (
        <button
          className="subtle"
          onClick={async () => {
            await fetch("/api/session", { method: "DELETE" });
            window.location.href = "/";
          }}
        >
          退出登录
        </button>
        )}
      </header>
      {!platformSkills && (
      <div className="admin-tabs">
        {(["skills", "templates"] as Kind[]).map((value) => (
          <button
            key={value}
            className={kind === value ? "active" : ""}
            onClick={() => setKind(value)}
          >
            {value === "skills" ? "Skills" : "模板"}
          </button>
        ))}
      </div>
      )}
      <div className="admin-layout">
        <aside className="catalog-list">
          <input
            aria-label="筛选目录"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="按技术栈、角色或名称搜索"
          />
          <select
            aria-label="目录状态"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="all">全部状态</option>
            <option value="enabled">已启用</option>
            <option value="disabled">已停用</option>
          </select>
          <button className="primary" onClick={() => choose(null)}>
            ＋ 新增{kind === "skills" ? " Skill" : "模板"}
          </button>
          {filtered.map((item) => (
            <button
              key={item.id}
              className={
                selected?.id === item.id
                  ? "catalog-item active"
                  : "catalog-item"
              }
              onClick={() => choose(item)}
            >
              <strong>{item.draft.name}</strong>
              <span>{item.id}</span>
              <small>
                {item.enabled ? "已启用" : "已停用"} ·{" "}
                {item.publishedVersion ? `v${item.publishedVersion}` : "草稿"}
              </small>
            </button>
          ))}
        </aside>
        <section className="catalog-detail">
          {platformSkills && (
            <form className="skill-import" onSubmit={importSkill}>
              <label>
                从 GitHub 导入
                <input
                  type="url"
                  required
                  value={importUrl}
                  onChange={(event) => setImportUrl(event.target.value)}
                  placeholder="https://github.com/…/blob/…/SKILL.md"
                />
              </label>
              <button type="submit" disabled={busy}>预览导入</button>
            </form>
          )}
          <form onSubmit={save}>
            <div className="detail-heading">
              <h2>
                {selected
                  ? draft.name
                  : `新增${kind === "skills" ? " Skill" : "模板"}`}
              </h2>
              <span>
                {selected ? `草稿修订 ${selected.revision}` : "新草稿"}
              </span>
            </div>
            <label>
              标识
              <input
                required
                value={draft.id}
                disabled={!!selected}
                onChange={(event) =>
                  setDraft({ ...draft, id: event.target.value })
                }
                pattern="[a-zA-Z0-9_-]+"
              />
            </label>
            <label>
              名称
              <input
                required
                value={draft.name}
                onChange={(event) =>
                  setDraft({ ...draft, name: event.target.value })
                }
              />
            </label>
            <label>
              说明
              <input
                value={draft.description}
                onChange={(event) =>
                  setDraft({ ...draft, description: event.target.value })
                }
              />
            </label>
            {"body" in draft ? (
              <>
                {draft.source && (
                  <p className="field-help">
                    来源 · <a
                      href={`https://github.com/${draft.source.repository}/blob/${draft.source.commit}/${draft.source.path.split("/").map(encodeURIComponent).join("/")}`}
                      target="_blank"
                      rel="noreferrer"
                    >{draft.source.repository} / {draft.source.path}</a>
                    {" · "}{draft.source.commit.slice(0, 10)}
                    {draft.source.license && ` · ${draft.source.license}`}
                  </p>
                )}
                <div className="field-row">
                  <label>
                    技术栈
                    <input
                      required
                      value={draft.stackIds.join(",")}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          stackIds: event.target.value
                            .split(",")
                            .map((value) => value.trim()),
                        })
                      }
                    />
                  </label>
                  <label>
                    角色
                    <input
                      required
                      value={draft.roleIds.join(",")}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          roleIds: event.target.value
                            .split(",")
                            .map((value) => value.trim()),
                        })
                      }
                    />
                  </label>
                </div>
                <p className="field-help">多个值用逗号分隔，* 表示通用。</p>
                <label>
                  任务类型
                  <select
                    value={draft.taskKinds.join(",")}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        taskKinds: event.target.value.split(
                          ",",
                        ) as Skill["taskKinds"],
                      })
                    }
                  >
                    <option value="generate,edit">生成与修改</option>
                    <option value="generate">生成</option>
                    <option value="edit">修改</option>
                  </select>
                </label>
                <label>
                  技能正文
                  <textarea
                    required
                    rows={12}
                    value={draft.body}
                    onChange={(event) =>
                      setDraft({ ...draft, body: event.target.value })
                    }
                  />
                </label>
              </>
            ) : (
              <>
                <label>
                  技术栈
                  <input
                    required
                    value={draft.stackId}
                    onChange={(event) =>
                      setDraft({ ...draft, stackId: event.target.value })
                    }
                  />
                </label>
                <label>
                  模板文件与运行约束
                  <textarea
                    className="config-input"
                    rows={18}
                    value={advanced}
                    onChange={(event) => setAdvanced(event.target.value)}
                    required
                    spellCheck={false}
                  />
                </label>
                <p className="field-help">
                  配置已注册的运行器、可写路径、必需 Skill 版本和模板文件集合。
                </p>
              </>
            )}
            {error && (
              <p role="alert" className="login-error">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="admin-notice">
                {notice}
              </p>
            )}
            <div className="admin-actions">
              <button className="primary" disabled={busy}>
                保存草稿
              </button>
              {selected && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => action("publish")}
                  >
                    发布已保存草稿
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      action(selected.enabled ? "disable" : "enable")
                    }
                  >
                    {selected.enabled ? "停用" : "启用"}
                  </button>
                </>
              )}
            </div>
          </form>
          {!!selected?.versions.length && (
            <section className="version-list">
              <h3>已发布版本</h3>
              {selected.versions.map((version) => (
                <div key={version}>
                  <span>
                    v{version}{" "}
                    {version === selected.publishedVersion && "· 当前发布"}
                  </span>
                  <button
                    onClick={async () => {
                      try {
                        setPublishedPreview(
                          await api(
                            `${endpoint}/${encodeURIComponent(selected.id)}?version=${version}`,
                          ),
                        );
                      } catch (reason) {
                        setError(
                          reason instanceof Error
                            ? reason.message
                            : "读取失败。",
                        );
                      }
                    }}
                  >
                    查看内容
                  </button>
                  <button
                    disabled={busy || version === selected.publishedVersion}
                    onClick={() => action("restore", version)}
                  >
                    恢复此版本
                  </button>
                </div>
              ))}
              {!!publishedPreview && (
                <pre className="published-preview">
                  {JSON.stringify(publishedPreview, null, 2)}
                </pre>
              )}
            </section>
          )}
        </section>
      </div>
    </main>
  );
}
