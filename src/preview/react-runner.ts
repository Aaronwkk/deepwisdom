import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import ts from "typescript";
import type { Runner, SourceFile } from "../core/contracts";
import { writeArtifact } from "./artifacts";
import { validateFiles } from "./static-runner";

const execute = promisify(execFile);

export const reactRunner: Runner = {
  id: "react-vite",
  version: 1,
  stackId: "react",
  async build(template, files) {
    const diagnostics = validateFiles(template, files);
    if (diagnostics.length) return { artifactId: "", diagnostics };
    if (
      template.writablePaths.includes("index.html") ||
      files.some(
        (file) =>
          file.path !== "index.html" &&
          !/^src\/[a-zA-Z0-9_/-]+\.(tsx|ts|jsx|js|css)$/.test(file.path) &&
          !template.files.some(
            (original) =>
              original.path === file.path && original.content === file.content,
          ),
      )
    ) {
      return {
        artifactId: "",
        diagnostics: [
          {
            stage: "files",
            message:
              "React 模板需保留只读 HTML 入口，源码文件限定在 src 目录。",
          },
        ],
      };
    }
    for (const file of files.filter((item) => /\.[jt]sx?$/.test(item.path))) {
      const source = ts.createSourceFile(
        file.path,
        file.content,
        ts.ScriptTarget.Latest,
        true,
        file.path.endsWith("tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );
      let hasImportMeta = false;
      function visit(node: ts.Node) {
        if (
          ts.isMetaProperty(node) &&
          node.keywordToken === ts.SyntaxKind.ImportKeyword
        )
          hasImportMeta = true;
        ts.forEachChild(node, visit);
      }
      visit(source);
      if (hasImportMeta)
        return {
          artifactId: "",
          diagnostics: [
            {
              stage: "build",
              path: file.path,
              message: "当前 React 模板不支持 import.meta 与构建时资源读取。",
            },
          ],
        };
    }
    // CSS resource reads and preprocessor imports are excluded from the fixed template.
    const css = files
      .filter((file) => file.path.endsWith(".css"))
      .map((file) => file.content)
      .join("\n")
      .replace(
        /\\([0-9a-fA-F]{1,6})\s?|\\([^\n])/g,
        (_match, hex: string, escaped: string) =>
          hex ? String.fromCodePoint(parseInt(hex, 16) || 0xfffd) : escaped,
      )
      .replace(/\/\*[\s\S]*?\*\//g, "");
    if (/@import|url\s*\(/i.test(css)) {
      return {
        artifactId: "",
        diagnostics: [
          {
            stage: "build",
            path: "src/styles.css",
            message:
              "当前模板样式支持纯 CSS，请移除 @import 与 url() 外部资源。",
          },
        ],
      };
    }
    const parent = resolve(".data/builds");
    await mkdir(parent, { recursive: true });
    const root = await mkdtemp(parent + "/react-");
    try {
      for (const file of files) {
        const path = resolve(root, file.path);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, file.content);
      }
      await execute(
        process.execPath,
        [
          "--max-old-space-size=512",
          "--import",
          "tsx",
          "scripts/build-react.ts",
          root,
        ],
        {
          cwd: process.cwd(),
          timeout: 30_000,
          maxBuffer: 128_000,
          env: { PATH: process.env.PATH, NODE_ENV: "production" },
        },
      );
      const output: SourceFile[] = [];
      for (const filename of await readdir(resolve(root, "dist"))) {
        output.push({
          path: filename,
          content: await readFile(resolve(root, "dist", filename), "utf8"),
        });
      }
      return { artifactId: await writeArtifact(output), diagnostics: [] };
    } catch (error) {
      const failure = error as Error & { stderr?: string };
      return {
        artifactId: "",
        diagnostics: [
          {
            stage: "build",
            message: (failure.stderr || failure.message)
              .replaceAll(root, "<project>")
              .slice(0, 4000),
          },
        ],
      };
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
};
