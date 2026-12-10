import type { Skill, Template } from "../core/contracts";

export const reactSkills: Skill[] = [
  {
    id: "react-generate",
    version: 2,
    name: "React 应用生成",
    description: "受限 React 模板的组件、状态与样式规范。",
    body: "Use project tools to read README and source files, implement the user request in React components under src, run the build and inspect the actual browser output. You can create new components under src. Available dependencies are react and react-dom/client. Keep index.html unchanged. Use accessible labels and stable data-edit-id on editable text. Preserve existing behavior during follow-up edits.",
    stackIds: ["react"],
    roleIds: ["generator"],
    taskKinds: ["generate", "edit"],
  },
  {
    id: "react-review",
    version: 2,
    name: "React 应用审查",
    description: "React 状态、交互与固定模板约束检查。",
    body: "Review React hooks, controlled inputs, list keys, state updates and user requirements. Verify imports stay within react, react-dom/client and the template source files. Entry files must stay unchanged. Report concrete regressions and file locations.",
    stackIds: ["react"],
    roleIds: ["reviewer"],
    taskKinds: ["generate", "edit"],
  },
];

export const reactTemplate: Template = {
  id: "react-vite",
  version: 2,
  name: "React",
  description: "用组件与状态构建交互应用，固定 React 依赖。",
  stackId: "react",
  runner: { id: "react-vite", version: 2 },
  writablePaths: ["src/**"],
  requiredSkills: [
    { id: "react-generate", version: 2, roleId: "generator" },
    { id: "react-review", version: 2, roleId: "reviewer" },
  ],
  files: [
    {
      path: "index.html",
      content:
        '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>新应用</title></head><body><div id="root"></div><script type="module" src="./src/main.tsx"></script></body></html>',
    },
    {
      path: "src/main.tsx",
      content:
        'import { createRoot } from "react-dom/client";\nimport App from "./App";\nimport "./styles.css";\ncreateRoot(document.getElementById("root")!).render(<App />);',
    },
    {
      path: "src/App.tsx",
      content: `export default function App() {
  return (
    <main>
      <h1 data-edit-id="title">新的应用</h1>
      <p>从左侧描述你想构建的内容。</p>
    </main>
  );
}`,
    },
    {
      path: "src/styles.css",
      content: `body {
  margin: 0;
  color: #273d33;
  background: #faf9f6;
  font-family: system-ui, sans-serif;
}
main { max-width: 1100px; margin: 0 auto; padding: 64px 32px; }`,
    },
    {
      path: "README.md",
      content:
        "# React application\n\nEntry: index.html and src/main.tsx. Main component: src/App.tsx. Styles: src/styles.css.\nCreate components in src as needed. Use React and browser APIs. Keep index.html unchanged.\nThe build_project tool compiles React and TypeScript in the browser. Use inspect_preview to observe browser output and test interactions before delivery.\n",
    },
  ],
};
