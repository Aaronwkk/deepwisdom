import assert from "node:assert/strict";
import { chromium } from "playwright";

async function smoke() {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 960 },
    });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("http://127.0.0.1:3000");
    await page.getByLabel("项目名称").fill("验收 · 求职看板");
    await page.getByRole("button", { name: "创建项目" }).click();
    await page.waitForURL(/\/projects\/[a-f0-9-]+$/);
    const preview = page.frameLocator('iframe[title="应用预览"]');
    await preview.getByRole("heading", { name: "我的求职进度" }).waitFor();
    await preview.getByLabel("公司 / 岗位").fill("验收公司 · 前端工程师");
    await preview
      .getByLabel("岗位状态", { exact: true })
      .selectOption("已结束");
    await preview.getByRole("button", { name: "添加岗位" }).click();
    await preview.getByLabel("筛选状态").selectOption("已结束");
    assert.equal(await preview.locator("#jobs li").count(), 1);
    assert.match(await preview.locator("#jobs").innerText(), /验收公司/);
    await page.reload();
    await preview.getByRole("heading", { name: "我的求职进度" }).waitFor();
    assert.equal(await preview.locator("#jobs li").count(), 2);
    await page.getByRole("tab", { name: "Code" }).click();
    await page.getByRole("button", { name: "app.js", exact: true }).click();
    assert.match(await page.locator("pre").innerText(), /function render/);
    await page.getByRole("tab", { name: "Preview" }).click();
    const previewUrl = await page.locator("iframe").getAttribute("src");
    assert.ok(previewUrl);
    const tampered = previewUrl.replace(
      /\/([a-f0-9]{64})\//,
      `/${"0".repeat(64)}/`,
    );
    assert.equal((await page.request.get(tampered)).status(), 403);
    assert.equal(
      (await page.request.get("http://127.0.0.1:4100/.env.local")).status(),
      404,
    );
    await page.screenshot({ path: ".data/studio-desktop.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: ".data/studio-mobile.png", fullPage: true });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS create, preview interaction, reload, source view, preview access and mobile layout",
    );
    console.log(page.url());
  } finally {
    await browser.close();
  }
}

smoke().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
