import assert from "node:assert/strict";
import { writeArtifact, discardArtifact } from "../src/preview/artifacts";
import { inspectArtifact } from "../src/preview/verify";

async function smoke() {
  const id = await writeArtifact([{
    path: "index.html",
    content: `<!doctype html><html><head><style>html{scroll-behavior:smooth}body{margin:0}main{min-height:2000px}button{margin-top:1200px}</style></head><body><main><h1 id="size"></h1><button onclick="document.getElementById('result').textContent='已点击'">底部按钮</button><p id="result"></p></main><script>document.getElementById('size').textContent=window.innerWidth+' × '+window.innerHeight;</script></body></html>`,
  }]);
  try {
    const desktop = await inspectArtifact(id, AbortSignal.timeout(30000), [
      { kind: "expect_text", text: "1280 × 900" },
      { kind: "click", name: "底部按钮", role: "button" },
      { kind: "expect_text", text: "已点击" },
    ]);
    assert.deepEqual(desktop.diagnostics, []);
    assert.equal(desktop.checkedActions, 3);
    const mobile = await inspectArtifact(id, AbortSignal.timeout(30000), [
      { kind: "expect_text", text: "390 × 844" },
      { kind: "click", name: "底部按钮", role: "button" },
      { kind: "expect_text", text: "已点击" },
    ], { width: 390, height: 844 });
    assert.deepEqual(mobile.diagnostics, []);
    console.log("PASS actual iframe viewport and scroll-to-click in desktop and mobile observations");
  } finally { await discardArtifact(id); }
}

smoke().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
