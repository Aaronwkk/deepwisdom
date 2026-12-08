import assert from "node:assert/strict";
import { chromium } from "playwright";

async function smoke() {
  const projectId = process.argv[2];
  assert.ok(projectId, "Pass the project ID produced by test:agent");
  const origin = "http://127.0.0.1:3000";
  const path = `${origin}/api/projects/${projectId}`;
  const before = await fetch(path).then((response) => response.json());
  const response = await fetch(path + "/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      kind: "generate",
      requestId: crypto.randomUUID(),
      baseVersionId: before.headVersionId,
      request:
        "在现有预约工作台上增加预约日期从早到晚的默认排序。保留客户姓名、预约日期、添加预约、状态筛选、标记完成的原有功能和可访问标签。实际测试先添加较晚日期再添加较早日期，确认列表按日期排序。",
    }),
  });
  assert.equal(response.status, 202);
  const { runId } = await response.json();
  const events = await fetch(`${origin}/api/runs/${runId}/events`).then(
    (result) => result.text(),
  );
  assert.match(events, /event: version_committed/);
  const after = await fetch(path).then((result) => result.json());
  assert.notEqual(after.headVersionId, before.headVersionId);
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1500, height: 960 },
    });
    await page.goto(`${origin}/projects/${projectId}`);
    const frame = page.frameLocator("iframe");
    for (const [name, date] of [
      ["较晚预约", "2026-12-20"],
      ["较早预约", "2026-12-10"],
    ]) {
      await frame.getByLabel("客户姓名", { exact: true }).fill(name);
      await frame.getByLabel("预约日期", { exact: true }).fill(date);
      await frame
        .getByRole("button", { name: "添加预约", exact: true })
        .click();
    }
    const text = await frame.locator("body").innerText();
    assert.ok(text.indexOf("较早预约") < text.indexOf("较晚预约"));
    await frame
      .getByLabel("筛选状态", { exact: true })
      .selectOption({ label: "已完成" });
    assert.equal(await frame.getByText("较晚预约", { exact: true }).count(), 0);
    await frame
      .getByLabel("筛选状态", { exact: true })
      .selectOption({ label: "全部" });
    await frame.getByText("较晚预约", { exact: true }).waitFor();
    await page.screenshot({
      path: ".data/agent-workspace-preview.png",
      fullPage: true,
    });
    console.log(
      "PASS conversational iteration adds sorting while preserving creation and filtering",
    );
  } finally {
    await browser.close();
  }
}

smoke().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
