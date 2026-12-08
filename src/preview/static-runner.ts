import { Script } from "node:vm";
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
    size += Buffer.byteLength(file.content, "utf8");
    if (Buffer.byteLength(file.content, "utf8") > 200_000) {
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
    const script = files.find((file) => file.path === "app.js")!;
    try {
      new Script(script.content, { filename: "app.js" });
    } catch (error) {
      return {
        artifactId: "",
        diagnostics: [
          {
            stage: "build",
            path: "app.js",
            message:
              error instanceof Error ? error.message : "JavaScript 语法错误。",
          },
        ],
      };
    }
    return { artifactId: await writeArtifact(files), diagnostics: [] };
  },
};
