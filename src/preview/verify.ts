import { chromium } from "playwright";
import type { Diagnostic } from "../core/contracts";
import { previewUrl } from "./urls";

export async function verifyArtifact(id: string, signal: AbortSignal): Promise<Diagnostic[]> {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    timeout: 15_000,
  });
  const abort = () => { void browser.close(); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    const diagnostics: Diagnostic[] = [];
    page.on("pageerror", (error) => diagnostics.push({ stage: "preview", message: error.message }));
    page.on("requestfailed", (request) => diagnostics.push({ stage: "preview", message: `资源加载失败：${new URL(request.url()).pathname.split("/").pop()}` }));
    page.on("response", (response) => {
      if (response.status() >= 400) diagnostics.push({ stage: "preview", message: `资源返回 HTTP ${response.status()}` });
    });
    await page.setContent(`<iframe title="verify" sandbox="allow-scripts allow-forms" src="${previewUrl(id)}"></iframe>`, { waitUntil: "load", timeout: 15_000 });
    const frame = page.frameLocator('iframe[title="verify"]');
    const children = await frame.locator("body > *").count();
    if (!children) diagnostics.push({ stage: "preview", message: "页面没有可见的应用入口。" });
    return diagnostics;
  } finally {
    signal.removeEventListener("abort", abort);
    await browser.close();
  }
}
