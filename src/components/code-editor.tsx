"use client";

import Editor, { loader } from "@monaco-editor/react";
import { useEffect, useRef } from "react";
import type { editor } from "monaco-editor";
import type { SourceFile } from "../core/contracts";

loader.config({ paths: { vs: "/api/editor/vs" } });

export function CodeEditor({
  projectId,
  path,
  files,
  readOnly,
  onChange,
}: {
  projectId: string;
  path: string;
  files: SourceFile[];
  readOnly: boolean;
  onChange: (path: string, content: string) => void;
}) {
  const monacoRef = useRef<typeof import("monaco-editor") | null>(null);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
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
  );
}
