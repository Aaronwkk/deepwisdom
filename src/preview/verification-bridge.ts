import type { BrowserAction } from "./browser-actions";
import type { Diagnostic } from "../core/contracts";

function verifyInFrame(session: string) {
  const diagnostics: Diagnostic[] = [];
  const send = (type: string, data: object) => parent.postMessage({ type, session, ...data }, "*");
  const report = (message: string) => {
    if (diagnostics.length < 20) diagnostics.push({ stage: "preview", message: message.slice(0, 1000) });
  };
  window.addEventListener("error", (event) => report(event.message || "预览资源无法加载。"), true);
  window.addEventListener("unhandledrejection", (event) => report(String(event.reason)));
  document.addEventListener("securitypolicyviolation", () => report("预览尝试加载超出沙箱范围的资源。"));

  const normalize = (value: string) => value.replace(/\s+/g, " ").trim();
  function visible(node: Element) {
    return node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible";
  }
  function name(node: Element) {
    const referenced = node.getAttribute("aria-labelledby")?.split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent).join(" ");
    const label = "labels" in node
      ? Array.from((node as HTMLInputElement).labels ?? []).map((element) => element.textContent).join(" ") : "";
    return normalize(node.getAttribute("aria-label") || referenced || label ||
      (node instanceof HTMLInputElement && node.type === "submit" ? node.value : "") ||
      node.textContent || node.getAttribute("placeholder") || "");
  }
  function role(node: Element) {
    if (node instanceof HTMLInputElement) {
      if (["radio", "checkbox"].includes(node.type)) return node.type;
      if (["submit", "button", "reset"].includes(node.type)) return "button";
      return "textbox";
    }
    return node.getAttribute("role") ?? ({ A: "link", BUTTON: "button", SELECT: "select", TEXTAREA: "textbox" } as Record<string, string>)[node.tagName];
  }
  const controlSelector = "button,a,input,select,textarea,[role]";
  function selector(node: Element): string {
    if (node.id && document.querySelectorAll("#" + CSS.escape(node.id)).length === 1) return "#" + CSS.escape(node.id);
    if (!node.parentElement) return node.tagName.toLowerCase();
    return selector(node.parentElement) + " > :nth-child(" + (Array.from(node.parentElement.children).indexOf(node) + 1) + ")";
  }
  function matchesText(text: string, exact: boolean) {
    const matches = (node: Element) => visible(node) && (exact
      ? normalize(node.textContent ?? "") === normalize(text)
      : normalize(node.textContent ?? "").includes(normalize(text)));
    return Array.from(document.body.querySelectorAll("*")).filter((node) =>
      matches(node) && !Array.from(node.children).some(matches));
  }
  function act(action: BrowserAction) {
    if (action.kind === "expect_text") return matchesText(action.text, false).length > 0;
    if (action.kind === "expect_hidden") return matchesText(action.text, true).length === 0;
    if (action.kind === "expect_text_order") {
      const [first] = matchesText(action.first, true);
      const [second] = matchesText(action.second, true);
      return Boolean(first && second && first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    }
    const candidates = action.selector ? document.querySelectorAll(action.selector) : document.querySelectorAll(controlSelector);
    const targets = Array.from(candidates).filter((node) => visible(node) && !node.matches(":disabled") && (
      action.selector || (action.kind === "click" ? role(node) === action.role && name(node) === action.name : name(node) === action.label)
    ));
    if (targets.length > 1) throw new Error("找到多个目标，请使用唯一选择器。");
    const [node] = targets;
    if (!(node instanceof HTMLElement)) return false;
    if (action.kind === "click") {
      node.click();
      return true;
    }
    if (action.kind === "select") {
      if (!(node instanceof HTMLSelectElement) || !Array.from(node.options).some((option) => option.value === action.value)) return false;
      node.value = action.value;
    } else {
      if (!(node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) || node.readOnly) return false;
      const prototype = node instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(node, action.value);
    }
    node.dispatchEvent(new Event("input", { bubbles: true }));
    node.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }
  const afterPaint = () => new Promise<void>((resolve) => setTimeout(resolve, 25));
  window.addEventListener("message", async (event) => {
    if (event.source !== parent || event.data?.session !== session || event.data?.type !== "atoms:inspect") return;
    const { actions, timeout, id } = event.data as { actions: BrowserAction[]; timeout: number; id: number };
    let checkedActions = 0;
    const failures: Diagnostic[] = [];
    try {
      for (const action of actions) {
        const end = performance.now() + timeout;
        while (!act(action)) {
          if (performance.now() >= end) throw new Error("未找到预期内容或可用控件。");
          await afterPaint();
        }
        checkedActions++;
        await afterPaint();
      }
    } catch (error) {
      failures.push({
        stage: "preview",
        message: "第 " + (checkedActions + 1) + " 步（" + actions[checkedActions].kind + "）失败：" + String(error),
      });
    }
    const elements = Array.from(document.querySelectorAll(controlSelector)).filter(visible).slice(0, 80).map((node) => ({
      role: role(node), name: name(node).slice(0, 150), selector: selector(node),
      ...(node instanceof HTMLSelectElement ? {
        options: Array.from(node.options).map((option) => ({ label: option.label, value: option.value })),
      } : {}),
    }));
    send("atoms:inspection", {
      id, diagnostics: [...diagnostics, ...failures], text: document.body.innerText.slice(0, 6000), elements, checkedActions,
    });
  });
  window.addEventListener("load", async () => {
    const end = performance.now() + 2500;
    while (!Array.from(document.body.querySelectorAll("body *")).some((node) =>
      !node.matches("script,style,link") && visible(node) &&
      (node.children.length === 0 || Array.from(node.childNodes).some((child) =>
        child.nodeType === Node.TEXT_NODE && child.textContent?.trim())),
    )) {
      if (performance.now() > end) {
        report("预览没有渲染可见内容。");
        break;
      }
      await afterPaint();
    }
    send("atoms:ready", { diagnostics });
  }, { once: true });
}

export function verificationBridge(session: string) {
  return `<script>(${verifyInFrame.toString()})(${JSON.stringify(session)});</script>`;
}
