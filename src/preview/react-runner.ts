import ts from "typescript";
import type { Runner } from "../core/contracts";
import { studioAssetsPath } from "../core/site-assets";
import { writeArtifact } from "./artifacts";
import { validateFiles } from "./static-runner";

const runtimeModules: Record<string, string> = {
  react: "react",
  "react-dom/client": "client",
  "react/jsx-runtime": "jsx",
};

let runtime: Promise<string> | undefined;

function loadRuntime() {
  runtime ??= fetch(`${studioAssetsPath}/react-preview.js`).then((response) => {
    if (!response.ok) throw new Error("无法读取 React 预览运行时。");
    return response.text();
  }).catch((error: unknown) => {
    runtime = undefined;
    throw error;
  });
  return runtime;
}

function resolveModule(source: string, from: string, paths: Set<string>) {
  if (Object.hasOwn(runtimeModules, source)) return source;
  if (!/^(\.{1,2}\/|\/src\/)/.test(source)) return;
  const parts = source.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of source.split("/")) {
    if (part === "." || !part) continue;
    if (part === "..") {
      if (parts.length <= 1) return;
      parts.pop();
    } else parts.push(part);
  }
  const path = parts.join("/");
  return [path, ...[".tsx", ".ts", ".jsx", ".js"].flatMap((ext) => [path + ext, path + "/index" + ext])]
    .find((item) => paths.has(item));
}

export const reactRunner: Runner = {
  id: "react-vite",
  version: 1,
  stackId: "react",
  async build(template, files) {
    const diagnostics = validateFiles(template, files);
    if (diagnostics.length) return { artifactId: "", diagnostics };
    const fail = (message: string, path?: string) => ({
      artifactId: "",
      diagnostics: [{ stage: "build" as const, message, path }],
    });
    const entry = files.find(({ path }) => path === "index.html");
    const sources = files.filter(({ path }) => /^src\/[a-zA-Z0-9_/-]+\.(tsx|ts|jsx|js|css)$/.test(path));
    if (!entry || template.writablePaths.includes("index.html") ||
      files.some((file) => file !== entry && !sources.includes(file) &&
        !template.files.some((original) => original.path === file.path && original.content === file.content))) {
      return fail("React 模板需保留只读 HTML 入口，源码文件限定在 src 目录。");
    }
    const paths = new Set(sources.map(({ path }) => path));
    const factories: string[] = [];
    const dependencies: Record<string, Record<string, string>> = Object.create(null);
    for (const { path, content } of sources) {
      if (path.endsWith(".css")) {
        const css = content
          .replace(/\\([0-9a-fA-F]{1,6})\s?|\\([^\n])/g, (_match, hex: string, escaped: string) => {
            const point = parseInt(hex, 16);
            return hex ? String.fromCodePoint(point > 0 && point <= 0x10ffff ? point : 0xfffd) : escaped;
          })
          .replace(/\/\*[\s\S]*?\*\//g, "");
        if (/@import|url\s*\(/i.test(css)) return fail("当前模板样式支持纯 CSS，请移除 @import 与 url() 资源。", path);
        factories.push(`factories[${JSON.stringify(path)}] = () => {
          const style = document.createElement("style");
          style.textContent = ${JSON.stringify(content)};
          document.head.append(style);
        };`);
        continue;
      }
      const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
      const imports: Record<string, string> = Object.create(null);
      let issue = "";
      function visit(node: ts.Node) {
        if (issue) return;
        if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
          issue = "当前 React 模板不支持 import.meta 与构建时资源读取。";
          return;
        }
        let specifier: ts.Node | undefined;
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
        if (ts.isExternalModuleReference(node)) specifier = node.expression;
        if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
          specifier = node.arguments[0] ?? node;
        }
        if (specifier) {
          const target = ts.isStringLiteralLike(specifier) && resolveModule(specifier.text, path, paths);
          if (!target || !ts.isStringLiteralLike(specifier)) {
            issue = "模板只允许 React 与已登记的源码导入。";
            return;
          }
          imports[specifier.text] = target;
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
      if (issue) return fail(issue, path);
      imports["react/jsx-runtime"] = "react/jsx-runtime";
      dependencies[path] = imports;
      const { outputText, diagnostics = [] } = ts.transpileModule(content, {
        fileName: path,
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
        reportDiagnostics: true,
      });
      const error = diagnostics.find((item) => item.category === ts.DiagnosticCategory.Error);
      if (error) return fail(ts.flattenDiagnosticMessageText(error.messageText, "\n"), path);
      factories.push(`factories[${JSON.stringify(path)}] = function(require, module, exports) {\n${outputText}\n};`);
    }
    const main = /<script\b[^>]*\bsrc=["'](?:\.\/|\/)?(src\/[^"']+)["'][^>]*>\s*<\/script>/i.exec(entry.content);
    if (!main || !paths.has(main[1])) return fail("缺少 React 源码入口。", "index.html");
    const js = `${await loadRuntime()}
(() => {
  const factories = Object.create(null);
  const cache = Object.create(null);
  const imports = JSON.parse(${JSON.stringify(JSON.stringify(dependencies))});
  const packages = ${JSON.stringify(runtimeModules)};
  ${factories.join("\n")}
  function load(path) {
    if (Object.hasOwn(packages, path)) return AtomsReact[packages[path]];
    if (Object.hasOwn(cache, path)) return cache[path].exports;
    if (!Object.hasOwn(factories, path)) throw new Error("预览模块不存在：" + path);
    const module = cache[path] = { exports: {} };
    factories[path]((name) => {
      if (!Object.hasOwn(imports[path] ?? {}, name)) throw new Error("预览模块不可用：" + name);
      return load(imports[path][name]);
    }, module, module.exports);
    return module.exports;
  }
  load(${JSON.stringify(main[1])});
})();
`;
    return {
      artifactId: await writeArtifact([
        { path: "index.html", content: entry.content.replace(main[0], '<script defer src="app.js"></script>') },
        { path: "app.js", content: js },
      ]),
      diagnostics: [],
    };
  },
};
