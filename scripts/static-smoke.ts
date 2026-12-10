import assert from "node:assert/strict";
import { chromium, type BrowserContext } from "playwright";

declare global {
  interface Window {
    monaco?: typeof import("monaco-editor");
  }
}

const site = new URL(process.argv[2] ?? "http://127.0.0.1:8080/");
site.pathname = site.pathname.replace(/\/?$/, "/");
const projectsPage = new URL("projects/", site);

async function exercise(context: BrowserContext) {
  const blocked: string[] = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const relativePath = url.pathname.slice(site.pathname.length);
    if (url.origin === site.origin && url.pathname.startsWith(site.pathname) && !relativePath.startsWith("api/")) {
      return route.continue();
    }
    blocked.push(url.origin + url.pathname);
    return route.abort();
  });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
  if (process.env.DEBUG_STATIC_SMOKE) page.on("console", (message) => console.log(message.type(), message.text().slice(0, 400)));
  page.setDefaultTimeout(15_000);
  await page.goto(site.href);
  await page.getByRole("button", { name: "试用待办清单示例" }).click();
  await page.getByRole("button", { name: /开始构建/ }).click();
  await page.waitForURL((url) => url.pathname === projectsPage.pathname && url.searchParams.has("id"));
  const projectUrl = page.url();
  const preview = page.frameLocator('iframe[title="应用预览"]');
  await page.getByText("已生成新版本").waitFor().catch(async (error: unknown) => {
    console.error(await page.locator("main").innerText(), { pageErrors, blocked });
    throw error;
  });
  await preview.getByRole("heading", { name: "我的任务清单" }).waitFor();
  await preview.getByLabel("新任务").fill("验证静态站点");
  await preview.getByRole("button", { name: "添加任务" }).click();
  await preview.getByRole("checkbox", { name: "验证静态站点" }).check();
  await preview.getByRole("checkbox", { name: "仅显示未完成" }).check();
  await preview.getByText("验证静态站点").waitFor({ state: "hidden" });

  await page.getByRole("button", { name: /点选文本/ }).click();
  await preview.getByRole("heading", { name: "我的任务清单" }).click();
  await page.getByText("已选中 · 我的任务清单").waitFor();
  await page.getByLabel("你想构建或修改什么？").fill("改成「本周计划」");
  await page.getByRole("button", { name: /发送需求/ }).click();
  await preview.getByRole("heading", { name: "本周计划" }).waitFor();

  await page.getByRole("tab", { name: /Code/ }).click();
  await page.getByRole("button", { name: /App\.tsx/ }).first().click();
  await page.locator(".monaco-editor").waitFor().catch((error: unknown) => {
    console.error("Monaco did not open", { pageErrors, blocked });
    throw error;
  });
  await page.waitForFunction(() => Boolean(window.monaco?.editor.getModels().find((model) => model.uri.path.endsWith("/src/App.tsx"))));
  await page.evaluate((source) => {
    const model = window.monaco?.editor.getModels().find((item) => item.uri.path.endsWith("/src/App.tsx"));
    model?.setValue(source);
  }, 'export default function App() { return <h1 data-edit-id="title">已编辑的预览</h1>; }');
  await page.getByRole("button", { name: "保存草稿" }).click();
  await page.getByText("草稿已保存，尚未应用").waitFor();
  await page.reload();
  await page.getByRole("tab", { name: /Code/ }).click();
  await page.getByText("草稿已保存，尚未应用").waitFor();
  await page.getByRole("button", { name: "应用到预览" }).click();
  await page.getByRole("tab", { name: /Preview/ }).click();
  await preview.getByRole("heading", { name: "已编辑的预览" }).waitFor();

  await page.getByLabel("版本历史").selectOption({ index: 1 });
  await preview.getByRole("heading", { name: "本周计划" }).waitFor();
  await page.getByRole("button", { name: "返回当前版本" }).click();
  await preview.getByRole("heading", { name: "已编辑的预览" }).waitFor();

  const reopened = await context.newPage();
  await reopened.goto(projectUrl);
  await reopened.frameLocator('iframe[title="应用预览"]').getByRole("heading", { name: "已编辑的预览" }).waitFor();
  await reopened.close();
  await page.goto(new URL("platform/skills/", site).href);
  await page.getByRole("heading", { name: "平台 Skills" }).waitFor();
  await page.getByText("React 应用生成", { exact: true }).first().waitFor();
  await page.goto(projectUrl);
  await page.getByRole("button", { name: "删除项目", exact: true }).click();
  await page.getByRole("button", { name: "确认删除" }).click();
  await page.waitForURL(site.href);
  await page.reload();
  await page.getByText("你的项目会保存在这里").waitFor();
  assert.deepEqual(blocked, [], "the local demo should use only static files");
  assert.deepEqual(pageErrors, []);
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  try {
    await exercise(await browser.newContext());
    console.log("Static export verified: local generation, preview interactions, drafts, history, reload and deletion.");
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
