import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";

async function replaceSource(page: Page, text: string) {
  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText(text);
}

async function smoke() {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1500, height: 960 },
    });
    const created = await page.request.post(
      "http://127.0.0.1:3000/api/projects",
      { data: { name: "编辑器验收" } },
    );
    assert.equal(created.status(), 201);
    const { projectId } = await created.json();
    const api = "http://127.0.0.1:3000/api/projects/" + projectId;
    const initial = await (await page.request.get(api)).json();
    await page.goto(api.replace("/api", ""));
    await page
      .frameLocator("iframe")
      .getByRole("heading", { name: "新的应用" })
      .waitFor();
    await page.getByRole("tab", { name: /Code/ }).click();
    await page.locator(".monaco-editor").waitFor();
    await page
      .getByRole("button", { name: /README.md/ })
      .first()
      .click();
    assert.match(
      await page.locator(".draft-toolbar").innerText(),
      /已与预览同步/,
    );
    await page.getByRole("tab", { name: "App.tsx", exact: true }).click();
    const source =
      'export default function App() { return <main><h1 data-edit-id="title">手工编辑检查</h1></main>; }';
    await replaceSource(page, source);
    await page.getByRole("button", { name: "保存草稿", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "草稿已保存" }).waitFor();
    const saved = await (await page.request.get(api)).json();
    assert.equal(saved.headVersionId, initial.headVersionId);
    assert.ok(saved.draft);
    const conflict = await page.request.put(api + "/draft", {
      data: {
        baseVersionId: initial.headVersionId,
        revision: 0,
        files: initial.files,
      },
    });
    assert.equal(conflict.status(), 409);
    await page.reload();
    await page.getByRole("tab", { name: /Code/ }).click();
    await page.getByRole("status").filter({ hasText: "草稿已保存" }).waitFor();
    await page.getByRole("button", { name: "应用到预览" }).click();
    await page.getByRole("tab", { name: /Preview/ }).click();
    await page
      .frameLocator("iframe")
      .getByRole("heading", { name: "手工编辑检查" })
      .waitFor({ timeout: 120000 });
    const applied = await (await page.request.get(api)).json();
    assert.equal(applied.draft, null);
    const signed = applied.previewUrl;
    assert.equal(
      (
        await page.request.get(
          signed.replace(/\/([a-f0-9]{64})\//, "/" + "0".repeat(64) + "/"),
        )
      ).status(),
      403,
    );
    await page.getByRole("button", { name: "点选文本" }).click();
    await page
      .frameLocator("iframe")
      .getByRole("heading", { name: "手工编辑检查" })
      .click();
    await page
      .locator(".selection-chip")
      .filter({ hasText: "手工编辑检查" })
      .waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
    console.log(
      "PASS source tabs, no accidental edits, Monaco draft persistence/conflict, validated apply, preview access, element selection and mobile width",
    );
  } finally {
    await browser.close();
  }
}

smoke().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
