import type { BrowserAction, Viewport } from "./browser-actions";
export { browserActionSchema, previewViewportSchema } from "./browser-actions";
import type { Diagnostic } from "../core/contracts";
import { newId } from "../storage/local";
import { previewDocument } from "./document";

interface Observation {
  diagnostics: Diagnostic[];
  text: string;
  elements: { role?: string; name: string; selector: string; options?: { label: string; value: string }[] }[];
  checkedActions: number;
}

const defaultViewport = { width: 1280, height: 900 };

export class PreviewSession {
  private readonly frame = document.createElement("iframe");
  private readonly session = newId();
  private diagnostics: Diagnostic[] = [];
  private inspection = 0;

  private constructor(readonly artifactId: string, readonly viewport: Viewport, private readonly signal: AbortSignal) {}

  static async open(id: string, signal: AbortSignal, viewport: Viewport = defaultViewport) {
    signal.throwIfAborted();
    const preview = new PreviewSession(id, viewport, signal);
    const { frame, session } = preview;
    frame.sandbox.add("allow-scripts", "allow-forms");
    frame.referrerPolicy = "no-referrer";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    Object.assign(frame.style, {
      position: "fixed", left: "-3000px", top: "0", border: "0", pointerEvents: "none",
      width: viewport.width + "px", height: viewport.height + "px",
    });
    const html = previewDocument(id, session, true);
    signal.addEventListener("abort", preview.remove, { once: true });
    try {
      const ready = preview.waitFor<{ diagnostics: Diagnostic[] }>("atoms:ready", 7000);
      frame.srcdoc = html;
      document.body.append(frame);
      preview.diagnostics = (await ready).diagnostics;
      return preview;
    } catch (error) {
      await preview.close();
      throw error;
    }
  }

  private waitFor<T>(type: string, timeout: number, id?: number) {
    return new Promise<T>((resolve, reject) => {
      const deadline = AbortSignal.any([this.signal, AbortSignal.timeout(timeout)]);
      const clean = () => {
        window.removeEventListener("message", receive);
        deadline.removeEventListener("abort", abort);
      };
      const abort = () => {
        clean();
        reject(deadline.reason);
      };
      const receive = (event: MessageEvent) => {
        if (event.source !== this.frame.contentWindow || event.origin !== "null" ||
          event.data?.session !== this.session || event.data?.type !== type || event.data.id !== id) return;
        clean();
        resolve(event.data as T);
      };
      if (deadline.aborted) abort();
      else {
        window.addEventListener("message", receive);
        deadline.addEventListener("abort", abort, { once: true });
      }
    });
  }

  async inspect(actions: BrowserAction[] = [], timeout = 2500) {
    this.signal.throwIfAborted();
    const id = ++this.inspection;
    const result = this.waitFor<Observation>("atoms:inspection", timeout * Math.max(1, actions.length) + 2000, id);
    this.frame.contentWindow?.postMessage({ type: "atoms:inspect", session: this.session, actions, timeout, id }, "*");
    return { ...await result, viewport: this.viewport };
  }

  getDiagnostics() {
    this.signal.throwIfAborted();
    return this.diagnostics;
  }

  private remove = () => this.frame.remove();

  async close() {
    this.signal.removeEventListener("abort", this.remove);
    this.remove();
  }
}

export async function inspectArtifact(id: string, signal: AbortSignal, actions: BrowserAction[] = [], viewport?: Viewport) {
  const session = await PreviewSession.open(id, signal, viewport);
  try { return await session.inspect(actions); }
  finally { await session.close(); }
}

export async function verifyArtifact(id: string, signal: AbortSignal) {
  const session = await PreviewSession.open(id, signal);
  try { return session.getDiagnostics(); }
  finally { await session.close(); }
}
