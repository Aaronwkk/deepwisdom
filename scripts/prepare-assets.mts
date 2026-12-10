import { build } from "vite";

const target = "public/studio-assets";

await build({
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: "warn",
  base: "./",
  build: {
    outDir: target + "/monaco",
    emptyOutDir: true,
    lib: {
      entry: "scripts/monaco-runtime.ts",
      formats: ["es"],
      fileName: () => "monaco.js",
      cssFileName: "monaco",
    },
  },
});

await build({
  configFile: false,
  envDir: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  publicDir: false,
  logLevel: "warn",
  build: {
    outDir: target,
    emptyOutDir: false,
    lib: {
      entry: "scripts/preview-runtime.ts",
      name: "AtomsReact",
      formats: ["iife"],
      fileName: () => "react-preview.js",
    },
  },
});
