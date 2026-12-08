import { resolve, sep } from "node:path";
import { readdir } from "node:fs/promises";
import { build } from "vite";

const root = resolve(process.argv[2]);
const allowedPackages = new Set([
  "react",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "react-dom/client",
]);

async function compile() {
  const files = new Set(await readdir(root, { recursive: true }));
  await build({
    root,
    base: "./",
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: "error",
    plugins: [
      {
        name: "template-import-boundary",
        enforce: "pre",
        resolveId(source, importer) {
          if (
            !importer?.startsWith(root + sep) ||
            importer.includes("/node_modules/") ||
            source.startsWith("\0")
          )
            return;
          if (
            allowedPackages.has(source) ||
            source === "vite/modulepreload-polyfill"
          )
            return;
          if (
            source.startsWith(root + sep) &&
            files.has(source.slice(root.length + 1))
          )
            return;
          if (source.startsWith("/") && files.has(source.slice(1))) return;
          if (source.startsWith("./") || source.startsWith("../")) {
            const resolved = resolve(
              importer.split("?")[0],
              "..",
              source,
            ).slice(root.length + 1);
            if (
              files.has(resolved) ||
              [".tsx", ".ts", ".jsx", ".js"].some((extension) =>
                files.has(resolved + extension),
              )
            )
              return;
          }
          throw new Error("模板只允许 React 与已登记的源码导入。");
        },
      },
    ],
    build: {
      outDir: "dist",
      target: "es2022",
      modulePreload: false,
      cssCodeSplit: false,
      minify: true,
      sourcemap: false,
      rolldownOptions: {
        output: {
          entryFileNames: "app.js",
          chunkFileNames: "chunk-[hash].js",
          assetFileNames: "styles.css",
        },
      },
    },
  });
}

compile().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "React build failed");
  process.exitCode = 1;
});
