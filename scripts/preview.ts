import { createServer } from "node:http";
import { readArtifactFile } from "../src/preview/artifacts";
import { validPreviewSignature } from "../src/preview/urls";
import { selectionBridge } from "../src/preview/bridge";

const contentTypes: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
};

const server = createServer(async (request, response) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Referrer-Policy", "no-referrer");
  const previewOrigin = new URL(
    process.env.PREVIEW_ORIGIN ?? "http://127.0.0.1:4100",
  ).origin;
  response.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'none'",
      `script-src 'unsafe-inline' ${previewOrigin}`,
      `style-src 'unsafe-inline' ${previewOrigin}`,
      `img-src data: ${previewOrigin}`,
      "connect-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
      "sandbox allow-scripts allow-forms",
    ].join("; "),
  );
  try {
    const url = new URL(request.url ?? "/", previewOrigin);
    const match = /^\/a\/([a-f0-9-]{36})\/(\d+)\/([a-f0-9]{64})\/([^/]+)$/.exec(
      url.pathname,
    );
    if (request.method !== "GET" || !match) {
      response.writeHead(404).end("Not found");
      return;
    }
    const [, id, expires, token, filename] = match;
    if (!validPreviewSignature(id, expires, token)) {
      response.writeHead(403).end("Preview link expired or invalid");
      return;
    }
    const file = await readArtifactFile(id, filename);
    if (!file) {
      response.writeHead(404).end("Not found");
      return;
    }
    response.setHeader(
      "Content-Type",
      contentTypes[filename.split(".").pop()!] ?? "text/plain; charset=utf-8",
    );
    response
      .writeHead(200)
      .end(
        filename === "index.html"
          ? file.content + selectionBridge(token)
          : file.content,
      );
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Preview request failed",
    );
    response.writeHead(404).end("Artifact unavailable");
  }
});

server.listen(Number(process.env.PREVIEW_PORT ?? 4100), "127.0.0.1", () => {
  console.log(
    `Preview server listening on ${process.env.PREVIEW_ORIGIN ?? "http://127.0.0.1:4100"}`,
  );
});
