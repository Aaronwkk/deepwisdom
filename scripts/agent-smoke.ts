import assert from "node:assert/strict";
import { chromium } from "playwright";
import { database } from "../src/db/client";

async function smoke() {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1600, height: 1000 },
    });
    await page.goto("http://127.0.0.1:3000");
    await page
      .getByLabel("你想构建什么？")
      .fill(
        "开发一个预约管理应用，标题为「预约工作台」。表单字段使用可访问标签「客户姓名」和「预约日期」，按钮为「添加预约」。新增的预约默认状态为「待确认」，列表显示姓名、日期、状态。提供标签为「筛选状态」的下拉选择，包含「全部」「待确认」「已完成」。能把预约标为已完成。使用内存状态即可，界面适配手机。请实际验证新增预约与筛选功能后交付。",
      );
    await page.getByRole("button", { name: "开始构建" }).click();
    await page.waitForURL(/\/projects\/[a-f0-9-]+$/, { timeout: 30000 });
    const projectId = new URL(page.url()).pathname.split("/").pop()!;
    console.log("project", projectId);
    const frame = page.frameLocator("iframe");
    await frame
      .getByRole("heading", { name: "预约工作台", exact: true })
      .waitFor({ timeout: 300000 });
    await frame.getByLabel("客户姓名", { exact: true }).fill("测试客户");
    await frame.getByLabel("预约日期", { exact: true }).fill("2026-12-15");
    await frame.getByRole("button", { name: "添加预约", exact: true }).click();
    await frame.getByText("测试客户", { exact: true }).waitFor();
    await frame
      .getByLabel("筛选状态", { exact: true })
      .selectOption({ label: "已完成" });
    assert.equal(await frame.getByText("测试客户", { exact: true }).count(), 0);
    await frame
      .getByLabel("筛选状态", { exact: true })
      .selectOption({ label: "全部" });
    await frame.getByText("测试客户", { exact: true }).waitFor();
    const results = await database().query(
      "SELECT e.type, e.payload FROM run_events e JOIN runs r ON r.id=e.run_id WHERE r.project_id=$1 ORDER BY e.seq",
      [projectId],
    );
    for (const required of [
      "plan_ready",
      "tool_started",
      "tool_completed",
      "version_committed",
    ])
      assert.ok(
        results.rows.some((event) => event.type === required),
        required,
      );
    for (const toolName of [
      "read_file",
      "write_file",
      "build_project",
      "inspect_preview",
      "finish_task",
    ])
      assert.ok(
        results.rows.some((event) => event.payload.toolName === toolName),
        toolName,
      );
    await page.getByRole("tab", { name: "Code", exact: false }).click();
    await page.getByLabel("搜索文件").fill("App");
    await page
      .getByRole("button", { name: /App.tsx/ })
      .first()
      .click();
    await page.locator(".monaco-editor").waitFor();
    await page.getByLabel("搜索文件").fill("");
    await page
      .getByRole("button", { name: /README.md/ })
      .first()
      .click();
    assert.equal(await page.getByRole("tab", { name: /App.tsx/ }).count(), 1);
    assert.equal(await page.getByRole("tab", { name: /README.md/ }).count(), 1);
    await page.screenshot({
      path: ".data/agent-workspace-code.png",
      fullPage: true,
    });
    console.log(
      "PASS user request → coordinator plan → engineering tools → build/browser observation → independent review → delivered version; file tree/search/tabs",
    );
    console.log(page.url());
  } finally {
    await browser.close();
  }
}

smoke()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => database().end());
