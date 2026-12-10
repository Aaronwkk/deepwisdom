import ts from "typescript";
import {
  filesSchema,
  type Diagnostic,
  type Runner,
  type SourceFile,
  type Template,
} from "../core/contracts";
import { writeArtifact } from "./artifacts";
import { isWritablePath } from "../projects/paths";

export function validateFiles(
  template: Template,
  input: SourceFile[],
): Diagnostic[] {
  const parsed = filesSchema.safeParse(input);
  if (!parsed.success)
    return [{ stage: "files", message: "文件结构或大小不符合约束。" }];
  const paths = new Set<string>();
  let size = 0;
  for (const file of parsed.data) {
    const original = template.files.find((item) => item.path === file.path);
    if (
      (!original && !isWritablePath(template, file.path)) ||
      paths.has(file.path) ||
      file.path.includes("..") ||
      file.path.startsWith("/") ||
      file.path.includes("\\") ||
      file.path.includes("\0")
    ) {
      return [
        { stage: "files", path: file.path, message: "文件路径越界或重复。" },
      ];
    }
    if (
      original &&
      !isWritablePath(template, file.path) &&
      file.content !== original.content
    ) {
      return [
        {
          stage: "files",
          path: file.path,
          message: "模板入口文件为只读，请保留原始内容。",
        },
      ];
    }
    paths.add(file.path);
    const bytes = new TextEncoder().encode(file.content).byteLength;
    size += bytes;
    if (bytes > 200_000) {
      return [
        { stage: "files", path: file.path, message: "单文件超过 200 KB。" },
      ];
    }
  }
  if (size > 500_000)
    return [{ stage: "files", message: "项目文件总大小超过 500 KB。" }];
  const missing = template.files.find((file) => !paths.has(file.path));
  return missing
    ? [{ stage: "files", path: missing.path, message: "缺少模板必需文件。" }]
    : [];
}

export const staticRunner: Runner = {
  id: "static",
  version: 1,
  stackId: "static",
  async build(template, files) {
    const diagnostics = validateFiles(template, files);
    if (diagnostics.length) return { artifactId: "", diagnostics };
    for (const file of files.filter(({ path }) => path.endsWith(".js"))) {
      const { diagnostics = [] } = ts.transpileModule(file.content, {
        fileName: file.path,
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
        reportDiagnostics: true,
      });
      const error = diagnostics.find((item) => item.category === ts.DiagnosticCategory.Error);
      if (error) return {
        artifactId: "",
        diagnostics: [{ stage: "build", path: file.path, message: ts.flattenDiagnosticMessageText(error.messageText, "\n") }],
      };
    }
    return { artifactId: await writeArtifact(files), diagnostics: [] };
  },
};
