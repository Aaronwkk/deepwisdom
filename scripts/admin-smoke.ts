import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { createSession, sessionCookie } from "../src/auth/session";
import { reactTemplate } from "../src/templates/react";

async function smoke() {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    assert.equal(
      (
        await page.request.get("http://127.0.0.1:3000/api/admin/skills")
      ).status(),
      401,
    );
    const ordinary = await page.request.get(
      "http://127.0.0.1:3000/api/admin/skills",
      {
        headers: {
          cookie: `${sessionCookie}=${createSession("ordinary-user")}`,
        },
      },
    );
    assert.equal(ordinary.status(), 403);
    await page.goto("http://127.0.0.1:3000/admin");
    await page.waitForURL("**/login");
    await page.getByLabel("账号").fill(process.env.SUPER_ADMIN_USER_ID!);
    await page.getByLabel("密码").fill(process.env.SUPER_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.waitForURL("**/admin");
    const skillId = "review-extra-" + randomUUID().slice(0, 8);
    await page.getByLabel("标识", { exact: true }).fill(skillId);
    await page.getByLabel("名称", { exact: true }).fill("角色技能验收");
    await page.getByLabel("技术栈", { exact: true }).fill("react");
    await page.getByLabel("角色", { exact: true }).fill("reviewer");
    await page
      .getByLabel("技能正文")
      .fill(
        "Check the requested user interactions and preserve existing behavior.",
      );
    await page.getByRole("button", { name: "保存草稿", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "草稿已保存" }).waitFor();
    await page.getByRole("button", { name: "发布已保存草稿" }).click();
    await page
      .getByRole("status")
      .filter({ hasText: "新版本已发布" })
      .waitFor();
    const list = () =>
      page.request
        .get("http://127.0.0.1:3000/api/admin/skills")
        .then((response) => response.json());
    let item = (await list()).find(
      (entry: { id: string }) => entry.id === skillId,
    );
    const stale = await page.request.post(
      "http://127.0.0.1:3000/api/admin/skills",
      { data: { revision: 1, definition: item.draft } },
    );
    assert.equal(stale.status(), 409);
    await page
      .getByLabel("技能正文")
      .fill("Check accessible inputs and preserve existing user interactions.");
    await page.getByRole("button", { name: "保存草稿", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "草稿已保存" }).waitFor();
    await page.getByRole("button", { name: "发布已保存草稿" }).click();
    await page
      .getByRole("status")
      .filter({ hasText: "新版本已发布" })
      .waitFor();
    item = (await list()).find((entry: { id: string }) => entry.id === skillId);
    assert.equal(item.publishedVersion, 2);
    const restored = await page.request.post(
      `http://127.0.0.1:3000/api/admin/skills/${skillId}`,
      { data: { revision: item.revision, action: "restore", version: 1 } },
    );
    assert.equal(restored.status(), 200);
    const skills = await list();
    const required = skills.find(
      (entry: { id: string }) => entry.id === "react-generate",
    );
    assert.equal(
      (
        await page.request.post(
          "http://127.0.0.1:3000/api/admin/skills/react-generate",
          {
            data: { revision: required.revision, action: "disable" },
          },
        )
      ).status(),
      409,
    );
    const templateId = "budget-" + randomUUID().slice(0, 8);
    assert.equal(
      (
        await page.request.post("http://127.0.0.1:3000/api/admin/templates", {
          data: {
            revision: 0,
            definition: {
              ...reactTemplate,
              id: templateId,
              name: "运行配置验收",
            },
          },
        })
      ).status(),
      200,
    );
    assert.equal(
      (
        await page.request.post(
          `http://127.0.0.1:3000/api/admin/templates/${templateId}`,
          {
            data: { revision: 1, action: "publish" },
          },
        )
      ).status(),
      200,
    );
    await page.reload();
    await page.getByLabel("筛选目录").fill(skillId);
    await page.screenshot({ path: ".data/admin-desktop.png", fullPage: true });
    await page.request.post(
      `http://127.0.0.1:3000/api/admin/templates/${templateId}`,
      { data: { revision: 2, action: "disable" } },
    );
    const latest = (await list()).find(
      (entry: { id: string }) => entry.id === skillId,
    );
    await page.request.post(
      `http://127.0.0.1:3000/api/admin/skills/${skillId}`,
      { data: { revision: latest.revision, action: "disable" } },
    );
    console.log(
      "PASS admin UI login, anonymous and ordinary authorization, Skill drafts/publication/restore, revision conflict, dependency protection and template publication",
    );
    console.log("Optional Skill for React routing:", skillId);
  } finally {
    await browser.close();
  }
}

smoke().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
