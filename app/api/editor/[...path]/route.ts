import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

const root = resolve("node_modules/monaco-editor/min");
export async function GET(
  _request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const filename = resolve(root, ...path);
  if (!filename.startsWith(root + sep) || path[0] !== "vs")
    return new Response("Not found", { status: 404 });
  try {
    const content = await readFile(filename);
    const extension = filename.split(".").pop();
    const type =
      extension === "js"
        ? "text/javascript"
        : extension === "css"
          ? "text/css"
          : extension === "ttf"
            ? "font/ttf"
            : "application/octet-stream";
    return new Response(content, {
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
