import assert from "node:assert/strict";
import { chromium } from "playwright";
import { locateSelectedText } from "../src/projects/selection";

async function smoke() {
  const projectId = process.argv[2];
  assert.ok(projectId, "Pass a generated project ID");
  const origin = "http://127.0.0.1:3000";
  const before = await fetch(`${origin}/api/projects/${projectId}`).then((result) => result.json());
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 960 } });
    await page.goto(`${origin}/projects/${projectId}`);
    const frame = page.frameLocator("iframe");
    const currentTitle = await frame.locator('[data-edit-id="title"]').innerText();
    await page.getByRole("button", { name: "点选文本" }).click();
    await frame.locator('[data-edit-id="title"]').click();
    await page.locator(".selection-chip").filter({ hasText: currentTitle }).waitFor();
    await page.getByLabel("你想构建或修改什么？").fill("将选中的标题改为「预约安排」，保留其他文字和所有功能。");
    const accepted = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/runs"));
    await page.getByRole("button", { name: "发送需求" }).click();
    const { runId } = await (await accepted).json();
    const events = await fetch(`${origin}/api/runs/${runId}/events`).then((response) => response.text());
    assert.match(events, /event: version_committed/);
    await frame.getByRole("heading", { name: "预约安排", exact: true }).waitFor();
    const after = await fetch(`${origin}/api/projects/${projectId}`).then((result) => result.json());
    const oldLocation = locateSelectedText(before.files, "title");
    const newLocation = locateSelectedText(after.files, "title");
    for (const file of before.files) {
      const updated = after.files.find((item: { path: string }) => item.path === file.path);
      assert.ok(updated);
      if (file.path === oldLocation.path) {
        assert.equal(file.content.slice(0, oldLocation.start), updated.content.slice(0, newLocation.start));
        assert.equal(file.content.slice(oldLocation.end), updated.content.slice(newLocation.end));
      } else assert.equal(file.content, updated.content);
    }
    await page.reload();
    await page.frameLocator("iframe").getByRole("heading", { name: "预约安排", exact: true }).waitFor();
    console.log("PASS selected-element task uses the Agent loop and preserves all source outside the target text");
  } finally { await browser.close(); }
}

smoke().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
