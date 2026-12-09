import { chromium, type Browser, type FrameLocator, type Page } from "playwright";
import type { BrowserAction, Viewport } from "./browser-actions";
export { browserActionSchema, previewViewportSchema } from "./browser-actions";
import type { Diagnostic } from "../core/contracts";
import { previewUrl } from "./urls";

export class PreviewSession {
  private readonly frame: FrameLocator;
  private readonly diagnostics: Diagnostic[] = [];
  private readonly abort: () => void;
  private closing?: Promise<void>;

  private constructor(
    private readonly browser: Browser,
    private readonly page: Page,
    readonly artifactId: string,
    readonly viewport: Viewport,
    private readonly signal: AbortSignal,
  ) {
    this.frame = page.frameLocator('iframe[title="verify"]');
    this.abort = () => { void this.close(); };
    signal.addEventListener("abort", this.abort, { once: true });
    page.on("pageerror", (error) => this.diagnostics.push({ stage: "preview", message: error.message }));
    page.on("requestfailed", (request) => this.diagnostics.push({
      stage: "preview", message: "资源加载失败：" + new URL(request.url()).pathname.split("/").pop(),
    }));
    page.on("response", (response) => {
      if (response.status() >= 400) this.diagnostics.push({
        stage: "preview",
        message: "资源 " + new URL(response.url()).pathname.split("/").pop() + " 返回 HTTP " + response.status(),
      });
    });
  }

  static async open(id: string, signal: AbortSignal, viewport: Viewport = { width: 1280, height: 900 }) {
    signal.throwIfAborted();
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      timeout: 15000,
    });
    const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
    page.setDefaultTimeout(10000);
    const session = new PreviewSession(browser, page, id, viewport, signal);
    try {
      await page.setContent(
        `<!doctype html><html><head><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style></head><body><iframe title="verify" width="${viewport.width}" height="${viewport.height}" sandbox="allow-scripts allow-forms" src="about:blank"></iframe></body></html>`,
        { waitUntil: "load", timeout: 15000 },
      );
      const iframe = page.locator('iframe[title="verify"]');
      await iframe.waitFor({ state: "visible" });
      const initialFrame = page.frames().find((frame) => frame.parentFrame() === page.mainFrame());
      if (!initialFrame) throw new Error("预览容器未初始化。");
      await initialFrame.waitForFunction(
        (size) => window.innerWidth === size.width && window.innerHeight === size.height,
        viewport,
        { timeout: 5000 },
      );
      const url = previewUrl(id);
      const navigation = page.waitForEvent("framenavigated", { predicate: (frame) => frame.url() === url, timeout: 15000 });
      await iframe.evaluate((element, target) => { (element as HTMLIFrameElement).src = target; }, url);
      const applicationFrame = await navigation;
      await applicationFrame.waitForLoadState("load", { timeout: 15000 });
      await session.frame.locator("html").evaluate((html) => {
        html.style.setProperty("scroll-behavior", "auto", "important");
        html.ownerDocument.body.style.setProperty("scroll-behavior", "auto", "important");
      });
      try {
        await session.frame.locator("body > :not(script)").first().waitFor({ state: "visible", timeout: 3000 });
      } catch {
        session.diagnostics.push({ stage: "preview", message: "预览没有渲染可见内容。" });
      }
      return session;
    } catch (error) {
      await session.close();
      throw error;
    }
  }

  async inspect(actions: BrowserAction[] = [], timeout = 10_000) {
    this.signal.throwIfAborted();
    const initialDiagnostics = this.diagnostics.length;
    const diagnostics = [...this.diagnostics];
    let checkedActions = 0;
    try {
      for (const action of actions) {
        this.signal.throwIfAborted();
        if (action.kind === "fill") {
          const target = action.selector ? this.frame.locator(action.selector) : this.frame.getByLabel(action.label, { exact: true });
          await target.fill(action.value, { timeout });
        }
        if (action.kind === "click") {
          const target = action.selector ? this.frame.locator(action.selector) : this.frame.getByRole(action.role, { name: action.name, exact: true });
          await target.click({ timeout });
        }
        if (action.kind === "select") {
          const target = action.selector ? this.frame.locator(action.selector) : this.frame.getByLabel(action.label, { exact: true });
          await target.selectOption(action.value, { timeout });
        }
        if (action.kind === "expect_text") {
          await this.frame.getByText(action.text).filter({ visible: true }).first().waitFor({ timeout });
        }
        if (action.kind === "expect_hidden") {
          await this.frame.getByText(action.text, { exact: true }).filter({ visible: true }).first()
            .waitFor({ state: "hidden", timeout });
        }
        if (action.kind === "expect_text_order") {
          const first = this.frame.getByText(action.first, { exact: true });
          const second = this.frame.getByText(action.second, { exact: true });
          await first.waitFor({ timeout });
          const secondElement = await second.elementHandle({ timeout });
          try {
            const follows = await first.evaluate(
              (firstElement, otherElement) =>
                Boolean(firstElement.compareDocumentPosition(otherElement) & Node.DOCUMENT_POSITION_FOLLOWING),
              secondElement,
              { timeout },
            );
            if (!follows) throw new Error(`预期「${action.first}」显示在「${action.second}」之前。`);
          } finally {
            await secondElement.dispose();
          }
        }
        checkedActions++;
      }
    } catch (error) {
      this.signal.throwIfAborted();
      const detail = error instanceof Error
        ? error.message.replace(/\u001b\[[0-9;]*m/g, "").slice(0, 1500)
        : "交互检查失败。";
      diagnostics.push({
        stage: "preview",
        message: "第 " + (checkedActions + 1) + " 步（" + actions[checkedActions].kind + "）失败：" + detail,
      });
    }
    const elements = await this.frame.locator("button,a,input,select,textarea,[role=button],[role=tab]").evaluateAll((nodes) => {
      return nodes.filter((node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden")
        .slice(0, 80).map((node) => {
          const parts: string[] = [];
          let current: Element | null = node;
          while (current && current.tagName !== "HTML") {
            if (current.id && document.querySelectorAll("#" + CSS.escape(current.id)).length === 1) {
              parts.unshift("#" + CSS.escape(current.id));
              break;
            }
            const editId = current.getAttribute("data-edit-id");
            if (editId && document.querySelectorAll("[data-edit-id=" + JSON.stringify(editId) + "]").length === 1) {
              parts.unshift("[data-edit-id=" + JSON.stringify(editId) + "]");
              break;
            }
            const parent: Element | null = current.parentElement;
            const index = parent ? Array.from(parent.children).indexOf(current) + 1 : 1;
            parts.unshift(current.tagName.toLowerCase() + ":nth-child(" + index + ")");
            current = parent;
          }
          const control = node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement ? node : null;
          const label = control ? Array.from(control.labels ?? []).map((element) => element.textContent ?? "").join(" ") : "";
          return {
            role: node.getAttribute("role") ?? ({ A: "link", BUTTON: "button", INPUT: "input", SELECT: "select", TEXTAREA: "textbox" } as Record<string, string>)[node.tagName],
            name: (node.getAttribute("aria-label") || label || node.textContent || node.getAttribute("placeholder") || "").replace(/\s+/g, " ").trim().slice(0, 150),
            selector: parts.join(" > "),
            ...(node instanceof HTMLSelectElement ? { options: Array.from(node.options).map((option) => ({ label: option.label, value: option.value })) } : {}),
          };
        });
    });
    return {
      diagnostics: [...diagnostics, ...this.diagnostics.slice(initialDiagnostics)],
      text: (await this.frame.locator("body").innerText()).slice(0, 6000),
      elements,
      checkedActions,
      viewport: this.viewport,
    };
  }

  getDiagnostics(): Diagnostic[] {
    this.signal.throwIfAborted();
    return [...this.diagnostics];
  }

  async close() {
    this.signal.removeEventListener("abort", this.abort);
    this.closing ??= this.browser.close().catch(() => {});
    await this.closing;
  }
}

export async function inspectArtifact(
  id: string,
  signal: AbortSignal,
  actions: BrowserAction[] = [],
  viewport: Viewport = { width: 1280, height: 900 },
) {
  const session = await PreviewSession.open(id, signal, viewport);
  try { return await session.inspect(actions); }
  finally { await session.close(); }
}

export async function verifyArtifact(id: string, signal: AbortSignal): Promise<Diagnostic[]> {
  const session = await PreviewSession.open(id, signal);
  try { return session.getDiagnostics(); }
  finally { await session.close(); }
}
