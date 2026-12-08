import type { Template } from "../core/contracts";

export function isWritablePath(template: Template, path: string): boolean {
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("..") ||
    path.includes("\\") ||
    path.includes("\0")
  )
    return false;
  return template.writablePaths.some((rule) =>
    rule.endsWith("/**") ? path.startsWith(rule.slice(0, -2)) : path === rule,
  );
}
