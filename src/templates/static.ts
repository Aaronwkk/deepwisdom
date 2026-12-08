import type { Skill, Template } from "../core/contracts";

export const staticSkills: Skill[] = [
  {
    id: "static-generate",
    version: 2,
    name: "原生网页生成",
    description: "原生网页的入口、资源和元素标识约定。",
    body: "Read the project README and relevant files with tools. Implement the user request in index.html, styles.css and app.js. Use local relative resources and accessible forms. Preserve existing behavior. Build the candidate and inspect the browser result before finishing.",
    stackIds: ["static"],
    roleIds: ["generator"],
    taskKinds: ["generate", "edit"],
  },
  {
    id: "static-review",
    version: 2,
    name: "原生网页审查",
    description: "检查需求覆盖、资源路径和可交互行为。",
    body: "Review all source files against the user request. Check resource references, event handlers, HTML semantics and regressions. Report actionable diagnostics with file paths.",
    stackIds: ["static"],
    roleIds: ["reviewer"],
    taskKinds: ["generate", "edit"],
  },
];

export const staticTemplate: Template = {
  id: "static-web",
  version: 2,
  name: "原生网页",
  description: "HTML、CSS 和 JavaScript，适合轻量交互应用。",
  stackId: "static",
  runner: { id: "static", version: 1 },
  writablePaths: ["index.html", "styles.css", "app.js"],
  requiredSkills: [
    { id: "static-generate", version: 2, roleId: "generator" },
    { id: "static-review", version: 2, roleId: "reviewer" },
  ],
  files: [
    {
      path: "index.html",
      content: `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>新应用</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <main id="app"><h1 data-edit-id="title">新的应用</h1><p>从左侧描述你想构建的内容。</p></main>
  <script src="app.js" crossorigin="anonymous"></script>
</body>
</html>`,
    },
    {
      path: "styles.css",
      content: `body {
  margin: 0;
  color: #273d33;
  background: #faf9f6;
  font-family: system-ui, sans-serif;
}
main { max-width: 900px; margin: 0 auto; padding: 64px 32px; }`,
    },
    {
      path: "app.js",
      content:
        "// Application behavior is implemented by the engineering Agent.\n",
    },
    {
      path: "README.md",
      content:
        "# Web project\n\nEntry: index.html. Styles: styles.css. Behavior: app.js.\nUse local relative resources and accessible labels. Build and inspect the preview after edits.\n",
    },
  ],
};
