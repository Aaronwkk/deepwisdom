import assert from "node:assert/strict";
import { chromium } from "playwright";

async function smoke() {
  const projectId = process.argv[2];
  assert.ok(projectId, "Pass the project ID produced by test:agent");
  const from = Number(process.argv[3] ?? "1");
  assert.ok(Number.isInteger(from) && from >= 1 && from <= 3, "Pass a starting round from 1 to 3");
  const origin = "http://127.0.0.1:3000";
  const path = `${origin}/api/projects/${projectId}`;
  async function change(request: string, referenceText?: string) {
    const before = await fetch(path).then((response) => response.json());
    const files = before.files as { path: string; content: string }[];
    let codeReference;
    if (referenceText) {
      for (const file of files) {
        const lines = file.content.split(/\r\n|\n|\r/);
        const index = lines.findIndex((line) =>
          line.trim() === referenceText ||
          line.includes(`>${referenceText}<`) ||
          line.includes(`aria-label="${referenceText}"`)
        );
        if (index < 0) continue;
        codeReference = {
          versionId: before.headVersionId,
          path: file.path,
          lines: { start: index + 1, end: index + 1, text: lines[index] },
        };
        break;
      }
      assert.ok(codeReference, "找不到筛选区的代码引用");
    }
    const response = await fetch(path + "/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "generate",
        requestId: crypto.randomUUID(),
        baseVersionId: before.headVersionId,
        request,
        ...(codeReference ? { codeReference } : {}),
      }),
    });
    assert.equal(response.status, 202);
    const { runId } = await response.json();
    console.log("run", runId, request);
    const events = await fetch(`${origin}/api/runs/${runId}/events`, {
      signal: AbortSignal.timeout(660_000),
    }).then((result) => result.text());
    assert.ok(events.includes("event: version_committed"), events.split("\n").slice(-12).join("\n"));
    const after = await fetch(path).then((result) => result.json());
    assert.notEqual(after.headVersionId, before.headVersionId);
  }
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 960 } });
    const cases = [
      {
        request: "在预约工作台增加预约日期从早到晚的默认排序，保留原有功能和可访问标签。",
        descending: false,
        filterLabel: "筛选状态",
      },
      {
        request: "把刚才加的默认排序改为降序，保留其余功能和可访问标签。",
        descending: true,
        filterLabel: "筛选状态",
      },
      {
        request: "只把引用代码里的筛选区标题改为「预约状态筛选」，保留其余内容和行为。",
        referenceText: "筛选状态",
        descending: true,
        filterLabel: "预约状态筛选",
      },
    ];
    for (const [index, item] of cases.entries()) {
      const round = index + 1;
      if (round < from - 1) continue;
      if (round >= from) await change(item.request, item.referenceText);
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
      const early = await frame.getByText("较早预约", { exact: true }).elementHandle();
      const late = frame.getByText("较晚预约", { exact: true });
      const lateBeforeEarly = await late.evaluate(
        (lateItem, earlyItem) =>
          !!(lateItem.compareDocumentPosition(earlyItem) & Node.DOCUMENT_POSITION_FOLLOWING),
        early,
      );
      await early.dispose();
      assert.equal(lateBeforeEarly, item.descending, `预约日期顺序，第 ${round} 轮`);
      await frame
        .getByLabel(item.filterLabel, { exact: true })
        .selectOption({ label: "已完成" });
      assert.equal(await frame.getByText("较晚预约", { exact: true }).count(), 0);
      await frame
        .getByLabel(item.filterLabel, { exact: true })
        .selectOption({ label: "全部" });
      await frame.getByText("较晚预约", { exact: true }).waitFor();
      console.log("PASS round", round);
    }
    await page.screenshot({
      path: ".data/agent-workspace-preview.png",
      fullPage: true,
    });
    console.log(
      "PASS appointment follow-ups preserve creation and filtering",
    );
  } finally {
    await browser.close();
  }
}

smoke().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
