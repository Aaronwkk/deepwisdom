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

async function exerciseReview(context: BrowserContext, scenario: "timeout" | "suggestion" | "unavailable" | "failed-acceptance") {
  const heading = "冒烟测试报告";
  const check = "确认报告标题";
  const acceptancePasses = scenario !== "failed-acceptance";
  if (scenario === "timeout") {
    await context.addInitScript(() => {
      const originalTimeout = AbortSignal.timeout.bind(AbortSignal);
      AbortSignal.timeout = (ms) => originalTimeout(ms === 25_000 ? 250 : ms);
    });
  }
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  let reviewCalls = 0;
  await page.route("https://api.deepseek.com/chat/completions", async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": site.origin,
          "access-control-allow-methods": "POST",
          "access-control-allow-headers": "authorization,content-type",
        },
      });
      return;
    }
    const request = route.request().postDataJSON();
    if (request.response_format) {
      reviewCalls++;
      const headers = { "access-control-allow-origin": site.origin };
      if (scenario === "timeout") {
        await new Promise((resolve) => setTimeout(resolve, 500));
        await route.fulfill({ status: 408, headers }).catch(() => {});
      } else if (scenario === "unavailable") {
        await route.fulfill({ status: 503, headers });
      } else {
        const review = { approved: false, diagnostics: [{ message: "补充核对筛选条件。", path: "src/App.tsx" }] };
        await route.fulfill({ headers, json: { choices: [{ message: { content: JSON.stringify(review) } }] } });
      }
      return;
    }
    type Call = [name: string, args: object];
    const available = request.tools.map((tool: { function: { name: string } }) => tool.function.name);
    let calls: Call[];
    if (available.includes("submit_plan")) {
      calls = [["submit_plan", {
        title: heading, deliverables: [heading], steps: ["显示报告"],
        checks: [{ description: check, actions: [{ kind: "expect_text", text: acceptancePasses ? heading : "缺失的验收内容" }] }],
      }]];
    } else if (available.includes("submit_design")) {
      calls = [["submit_design", { summary: heading, sections: ["报告"], mobileConstraints: ["单列排版"] }]];
    } else {
      calls = [
        ["write_file", {
          path: "src/App.tsx",
          content: 'export default function App() { return <main><h1>' + heading + '</h1></main>; }',
        }],
        ["build_project", {}],
        ["inspect_preview", { actions: [{ kind: "expect_text", text: heading }] }],
        ["finish_task", { summary: "已生成报告。" }],
      ];
    }
    await route.fulfill({
      headers: { "access-control-allow-origin": site.origin },
      json: { choices: [{ message: { tool_calls: calls.map(([name, args], index) => ({
        id: "call_" + index, type: "function", function: { name, arguments: JSON.stringify(args) },
      })) } }] },
    });
  });

  await page.goto(new URL("platform/model/", site).href);
  await page.getByLabel("API 令牌").fill("smoke-test-token");
  await page.getByRole("button", { name: "保存设置" }).click();
  await page.getByRole("status").filter({ hasText: "模型设置已保存" }).waitFor();
  await page.goto(site.href);
  await page.getByLabel("你想构建什么？").fill("生成冒烟测试报告");
  await page.getByRole("button", { name: /开始构建/ }).click();
  await page.waitForURL((url) => url.pathname === projectsPage.pathname && url.searchParams.has("id"));
  const preview = page.frameLocator('iframe[title="应用预览"]');
  const result = acceptancePasses
    ? page.getByText("已生成新版本", { exact: true })
    : page.locator(".run-error").filter({ hasText: "确认报告标题：第 1 步" });
  await result.waitFor().catch(async (error: unknown) => {
    console.error(await page.locator("main").innerText(), { reviewCalls });
    throw error;
  });
  assert.equal(reviewCalls, acceptancePasses ? 1 : 0);
  const details = page.locator(".execution-trace");
  if (await details.getAttribute("open") === null) await details.locator("summary").click();
  if (acceptancePasses) {
    await details.getByText("已通过 · " + check).waitFor();
    const expected = {
      timeout: "模型审查超时",
      suggestion: "审查建议 · 补充核对筛选条件。",
      unavailable: "模型审查暂不可用",
    };
    await details.getByText(expected[scenario]).waitFor();
    await page.reload();
    await preview.getByRole("heading", { name: heading }).waitFor();
  } else {
    await preview.getByRole("heading", { name: "新的应用" }).waitFor();
    assert.equal(await page.getByText("已生成新版本", { exact: true }).count(), 0);
  }
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  try {
    await exercise(await browser.newContext());
    console.log("Static export verified: local generation, preview interactions, drafts, history, reload and deletion.");
    for (const scenario of ["timeout", "suggestion", "unavailable", "failed-acceptance"] as const) {
      const context = await browser.newContext();
      try { await exerciseReview(context, scenario); }
      finally { await context.close(); }
    }
    console.log("Advisory review verified: suggestions, timeouts, and service errors allow delivery after browser acceptance. Failed checks preserve the prior version.");
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
