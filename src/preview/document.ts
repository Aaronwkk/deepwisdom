import { parse, serialize, type DefaultTreeAdapterMap } from "parse5";
import { getArtifact } from "./artifacts";
import { selectionBridge } from "./bridge";
import { verificationBridge } from "./verification-bridge";

const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' data:",
  "style-src 'unsafe-inline' data:",
  "img-src data:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

export function previewDocument(id: string, session: string, verify = false) {
  const files = getArtifact(id);
  const entry = files.find(({ path }) => path === "index.html");
  if (!entry) throw new Error("缺少预览入口 index.html。");
  const document = parse(entry.content);
  function visit(node: DefaultTreeAdapterMap["node"]) {
    if ("attrs" in node && (node.tagName === "link" || node.tagName === "script")) {
      const url = node.attrs.find(({ name }) => name === (node.tagName === "link" ? "href" : "src"));
      const type = node.tagName === "link" ? "text/css" : "text/javascript";
      const file = url && files.find(({ path }) => path === url.value.replace(/^\.\//, ""));
      if (url && file) {
        url.value = `data:${type};charset=utf-8,${encodeURIComponent(new TextDecoder().decode(new TextEncoder().encode(file.content)))}`;
        node.attrs = node.attrs.filter(({ name }) => name !== "crossorigin" && name !== "integrity");
      }
    }
    if ("childNodes" in node) node.childNodes.forEach(visit);
  }
  visit(document);
  const bridge = verify ? verificationBridge(session) : selectionBridge(session);
  return serialize(document).replace(/<head(?:\s[^>]*)?>/i, (head) =>
    head + '<meta http-equiv="Content-Security-Policy" content="' + policy + '">' +
    '<meta name="referrer" content="no-referrer">' + bridge,
  );
}
