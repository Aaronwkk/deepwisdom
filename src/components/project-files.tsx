"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { SourceFile } from "../core/contracts";
import type { CodeLocation } from "../projects/code-reference";

const CodeEditor = dynamic(
  () => import("./code-editor").then((module) => module.CodeEditor),
  { ssr: false },
);

interface TreeNode {
  name: string;
  path: string;
  children: TreeNode[];
  file: boolean;
}
function fileTree(files: SourceFile[]): TreeNode[] {
  const roots: TreeNode[] = [];
  for (const file of [...files].sort((left, right) =>
    left.path.localeCompare(right.path),
  )) {
    let children = roots;
    const segments = file.path.split("/");
    segments.forEach((name, index) => {
      const path = segments.slice(0, index + 1).join("/");
      let node = children.find((item) => item.path === path);
      if (!node) {
        node = {
          name,
          path,
          children: [],
          file: index === segments.length - 1,
        };
        children.push(node);
      }
      children = node.children;
    });
  }
  return roots;
}

export function ProjectFiles({
  projectId,
  files,
  baseFiles,
  writable,
  disabled,
  onChange,
  onReference,
}: {
  projectId: string;
  files: SourceFile[];
  baseFiles: SourceFile[];
  writable: (path: string) => boolean;
  disabled: boolean;
  onChange: (path: string, content: string) => void;
  onReference?: (location: CodeLocation) => void;
}) {
  const initial =
    files.find((file) => file.path === "src/App.tsx")?.path ??
    files[0]?.path ??
    "";
  const [tabs, setTabs] = useState([initial]);
  const [active, setActive] = useState(initial);
  const [query, setQuery] = useState("");
  const [treeVisible, setTreeVisible] = useState(true);
  function open(path: string) {
    setActive(path);
    setTabs((current) =>
      current.includes(path) ? current : [...current, path],
    );
  }
  function close(path: string) {
    const remaining = tabs.filter((item) => item !== path);
    setTabs(remaining);
    if (active === path) setActive(remaining.at(-1) ?? "");
  }
  function renderTree(nodes: TreeNode[]): React.ReactNode {
    return nodes.map((node) =>
      node.file ? (
        <button
          className={active === node.path ? "file-row active" : "file-row"}
          key={node.path}
          onClick={() => open(node.path)}
          title={node.path}
        >
          <span className="file-type">
            {node.name.split(".").pop()?.slice(0, 3)}
          </span>
          {node.name}
        </button>
      ) : (
        <details key={node.path} open>
          <summary>{node.name}</summary>
          <div className="folder-children">{renderTree(node.children)}</div>
        </details>
      ),
    );
  }
  const filtered = files.filter((file) =>
    file.path.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="project-code">
      {treeVisible && (
        <aside className="file-explorer">
          <div className="explorer-header">
            <span>项目文件</span>
            <button
              aria-label="收起文件树"
              onClick={() => setTreeVisible(false)}
            >
              ◧
            </button>
          </div>
          <input
            aria-label="搜索文件"
            placeholder="搜索文件…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <nav aria-label="项目文件树">{renderTree(fileTree(filtered))}</nav>
          {!filtered.length && <p className="no-files">没有匹配的文件</p>}
        </aside>
      )}
      <section className="file-editor">
        <div className="file-tabs" role="tablist" aria-label="打开的文件">
          {!treeVisible && (
            <button
              className="show-tree"
              aria-label="展开文件树"
              onClick={() => setTreeVisible(true)}
            >
              ◧
            </button>
          )}
          {tabs
            .filter((path) => files.some((file) => file.path === path))
            .map((path) => {
              const dirty =
                files.find((file) => file.path === path)?.content !==
                baseFiles.find((file) => file.path === path)?.content;
              return (
                <div
                  className={active === path ? "file-tab active" : "file-tab"}
                  key={path}
                >
                  <button
                    role="tab"
                    aria-selected={active === path}
                    title={path}
                    onClick={() => setActive(path)}
                  >
                    {path.split("/").pop()}
                    {dirty && <span className="tab-dirty">•</span>}
                  </button>
                  <button
                    aria-label={`关闭 ${path}`}
                    onClick={() => close(path)}
                  >
                    ×
                  </button>
                </div>
              );
            })}
        </div>
        {active && files.some((file) => file.path === active) ? (
          <>
            <div className="file-breadcrumb">
              {active.split("/").join(" / ")}
              {!writable(active) && <span>只读</span>}
            </div>
            <div className="monaco-container">
              <CodeEditor
                projectId={projectId}
                path={active}
                files={files}
                readOnly={disabled || !writable(active)}
                onChange={onChange}
                onReference={onReference}
              />
            </div>
          </>
        ) : (
          <div className="editor-empty">从左侧打开一个文件</div>
        )}
      </section>
    </div>
  );
}
