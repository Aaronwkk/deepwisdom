"use client";

import Editor, { loader } from "@monaco-editor/react";
import { useEffect, useRef } from "react";
import type { editor } from "monaco-editor";
import type { SourceFile } from "../core/contracts";
import type { CodeLocation } from "../projects/code-reference";

loader.config({ paths: { vs: "/api/editor/vs" } });

export function CodeEditor({
  projectId,
  path,
  files,
  readOnly,
  onChange,
  onReference,
}: {
  projectId: string;
  path: string;
  files: SourceFile[];
  readOnly: boolean;
  onChange: (path: string, content: string) => void;
  onReference?: (location: CodeLocation) => void;
}) {
  const monacoRef = useRef<typeof import("monaco-editor") | null>(null);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  function addReference() {
    const instance = editorRef.current;
    const model = instance?.getModel();
    const selection = instance?.getSelection();
    if (!onReference || !model || model.uri.path !== `/${projectId}/${path}`) return;
    if (!selection || selection.isEmpty()) {
      onReference({ path });
      return;
    }
    const start = selection.startLineNumber;
    const end = selection.endColumn === 1 && selection.endLineNumber > start
      ? selection.endLineNumber - 1
      : selection.endLineNumber;
    const text = model.getLinesContent().slice(start - 1, end).join("\n");
    onReference({ path, lines: { start, end, text } });
  }
  useEffect(
    () => () => {
      monacoRef.current?.editor
        .getModels()
        .filter((model) => model.uri.path.startsWith(`/${projectId}/`))
        .forEach((model) => model.dispose());
    },
    [projectId],
  );
  const extension = path.split(".").pop();
  const language =
    (
      {
        html: "html",
        css: "css",
        tsx: "typescript",
        ts: "typescript",
        js: "javascript",
        jsx: "javascript",
        json: "json",
        md: "markdown",
      } as Record<string, string>
    )[extension ?? ""] ?? "plaintext";
  return (
    <>
      {onReference && (
        <div className="code-reference-toolbar">
          <button type="button" className="subtle" onClick={addReference}>
            加入聊天
          </button>
        </div>
      )}
      <div className="monaco-content">
        <Editor
          height="100%"
          theme="vs"
          path={`file:///${projectId}/${path}`}
          language={language}
          value={files.find((file) => file.path === path)?.content ?? ""}
          keepCurrentModel
          saveViewState
          onMount={(instance: editor.IStandaloneCodeEditor, monaco) => {
            monacoRef.current = monaco;
            editorRef.current = instance;
          }}
          onChange={(value) => {
            const actualPath = editorRef.current?.getModel()?.uri.path;
            if (
              !readOnly &&
              value !== undefined &&
              actualPath === `/${projectId}/${path}`
            )
              onChange(path, value);
          }}
          options={{
            readOnly,
            minimap: { enabled: false },
            fontSize: 12,
            lineHeight: 21,
            padding: { top: 20 },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            wordWrap: "on",
          }}
          loading={<p className="editor-loading">正在打开编辑器…</p>}
        />
      </div>
    </>
  );
}
