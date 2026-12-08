import type { Skill, Template } from "../core/contracts";

export const staticSkills: Skill[] = [
  {
    id: "static-generate",
    version: 1,
    name: "原生网页生成",
    description: "原生网页的入口、资源和元素标识约定。",
    body: "Return index.html, styles.css and app.js. Use local relative asset URLs. Avoid external dependencies. Use data-edit-id for editable text. Preserve existing user flows when editing.",
    stackIds: ["static"],
    roleIds: ["generator"],
    taskKinds: ["generate", "edit"],
  },
  {
    id: "static-review",
    version: 1,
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
  version: 1,
  name: "原生网页",
  description: "HTML、CSS 和 JavaScript，适合轻量交互应用。",
  stackId: "static",
  runner: { id: "static", version: 1 },
  writablePaths: ["index.html", "styles.css", "app.js"],
  requiredSkills: [
    { id: "static-generate", version: 1, roleId: "generator" },
    { id: "static-review", version: 1, roleId: "reviewer" },
  ],
  files: [
    {
      path: "index.html",
      content: `<!doctype html>
<html lang="zh-CN">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>求职进度</title><link rel="stylesheet" href="styles.css"></head>
<body><main>
<p class="eyebrow">CAREER NOTES</p>
<h1 data-edit-id="title">我的求职进度</h1>
<p class="intro">把每一次机会，变成看得见的进展。</p>
<form id="job-form"><label for="job-name">公司 / 岗位</label><div class="inputs"><input id="job-name" name="name" placeholder="例如 飞书 · 前端工程师" required maxlength="100"><select name="status" aria-label="岗位状态"><option>待投递</option><option>面试中</option><option>已结束</option></select><button>添加岗位</button></div></form>
<div class="list-header"><h2>申请记录</h2><select id="filter" aria-label="筛选状态"><option>全部状态</option><option>待投递</option><option>面试中</option><option>已结束</option></select></div>
<ul id="jobs"></ul><p id="empty" hidden>这个状态下还没有岗位。</p>
</main><script src="app.js" crossorigin="anonymous"></script></body></html>`,
    },
    {
      path: "styles.css",
      content: `*{box-sizing:border-box}body{margin:0;background:#f4f2ed;color:#243a32;font-family:system-ui,sans-serif}main{max-width:820px;margin:0 auto;padding:64px 32px}.eyebrow{font-size:11px;letter-spacing:.2em;color:#718279}h1{font-family:Georgia,serif;font-size:42px;font-weight:500;margin:18px 0}.intro{color:#79827b;margin-bottom:40px}form{padding:24px;background:#fff;border-radius:12px;border:1px solid #e5e7df}label{display:block;font-size:12px;margin-bottom:12px}.inputs{display:flex;gap:10px}input,select,button{font:inherit;border:1px solid #dce1d7;border-radius:6px;padding:11px;background:white;color:inherit}input{min-width:0;flex:1}button{background:#294e3e;color:white;cursor:pointer}.list-header{display:flex;justify-content:space-between;align-items:center;margin:36px 0 14px}h2{font-size:16px;font-weight:500}ul{padding:0;list-style:none}li{display:flex;justify-content:space-between;background:white;padding:20px;border:1px solid #e3e6de;border-radius:8px;margin-bottom:10px}.status{font-size:12px;color:#527a66;background:#edf3eb;border-radius:20px;padding:5px 12px}#empty{color:#79827b}@media(max-width:600px){main{padding:30px 18px}.inputs{flex-wrap:wrap}input{flex-basis:100%}h1{font-size:32px}}`,
    },
    {
      path: "app.js",
      content: `const jobs = [{name:"Linear · 产品工程师",status:"面试中"},{name:"Notion · 前端工程师",status:"待投递"}];
const form = document.querySelector("#job-form");
const filter = document.querySelector("#filter");
function render() {
  const visible = jobs.filter(job => filter.value === "全部状态" || job.status === filter.value);
  const list = document.querySelector("#jobs");
  list.replaceChildren();
  for (const job of visible) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    const status = document.createElement("span");
    name.textContent = job.name;
    status.textContent = job.status;
    status.className = "status";
    item.append(name, status);
    list.append(item);
  }
  document.querySelector("#empty").hidden = visible.length > 0;
}
form.addEventListener("submit", event => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get("name")).trim();
  if (!name) return;
  jobs.push({name, status:String(data.get("status"))});
  form.reset();
  render();
});
filter.addEventListener("change", render);
render();`,
    },
  ],
};
