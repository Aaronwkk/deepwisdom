import { parse, parseFragment, type DefaultTreeAdapterMap } from "parse5";
import ts from "typescript";
import type { SourceFile } from "../core/contracts";

interface TextLocation {
  path: string;
  start: number;
  end: number;
  text: string;
}

function htmlText(node: DefaultTreeAdapterMap["node"]): string {
  if (node.nodeName === "#text")
    return (node as DefaultTreeAdapterMap["textNode"]).value;
  if ("childNodes" in node) return node.childNodes.map(htmlText).join("");
  return "";
}

function htmlLocations(file: SourceFile, id: string): TextLocation[] {
  const found: TextLocation[] = [];
  function visit(node: DefaultTreeAdapterMap["node"]) {
    if (
      "attrs" in node &&
      node.attrs.some(
        (attr) => attr.name === "data-edit-id" && attr.value === id,
      )
    ) {
      if (node.childNodes.some((child) => child.nodeName !== "#text"))
        throw new Error("请选择只包含文本的元素。");
      const location = node.sourceCodeLocation;
      if (!location?.startTag || !location.endTag)
        throw new Error("无法定位目标文本。");
      found.push({
        path: file.path,
        start: location.startTag.endOffset,
        end: location.endTag.startOffset,
        text: htmlText(node).trim(),
      });
    }
    if ("childNodes" in node) node.childNodes.forEach(visit);
  }
  visit(parse(file.content, { sourceCodeLocationInfo: true }));
  return found;
}

function jsxLocations(file: SourceFile, id: string): TextLocation[] {
  const source = ts.createSourceFile(
    file.path,
    file.content,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: TextLocation[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isJsxElement(node) &&
      node.openingElement.attributes.properties.some(
        (attr) =>
          ts.isJsxAttribute(attr) &&
          attr.name.getText(source) === "data-edit-id" &&
          attr.initializer &&
          ts.isStringLiteral(attr.initializer) &&
          attr.initializer.text === id,
      )
    ) {
      const text = node.children
        .map((child) => {
          if (ts.isJsxText(child))
            return htmlText(parseFragment(child.getText(source)));
          if (
            ts.isJsxExpression(child) &&
            child.expression &&
            ts.isStringLiteral(child.expression)
          )
            return child.expression.text;
          throw new Error("请选择只包含静态文本的元素。");
        })
        .join("")
        .trim();
      found.push({
        path: file.path,
        start: node.openingElement.end,
        end: node.closingElement.getStart(source),
        text,
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

export function locateSelectedText(
  files: SourceFile[],
  id: string,
): TextLocation {
  const matches = files.flatMap((file) =>
    file.path.endsWith(".html")
      ? htmlLocations(file, id)
      : /\.[jt]sx$/.test(file.path)
        ? jsxLocations(file, id)
        : [],
  );
  if (matches.length !== 1)
    throw new Error("无法唯一定位目标文本，请重新点选。");
  return matches[0];
}

export function applySelectedText(
  base: SourceFile[],
  candidate: SourceFile[],
  id: string,
): SourceFile[] {
  const original = locateSelectedText(base, id);
  const updated = locateSelectedText(candidate, id);
  const escaped = updated.text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("{", "&#123;")
    .replaceAll("}", "&#125;");
  return base.map((file) =>
    file.path === original.path
      ? {
          ...file,
          content:
            file.content.slice(0, original.start) +
            escaped +
            file.content.slice(original.end),
        }
      : file,
  );
}
