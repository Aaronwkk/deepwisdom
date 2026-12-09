import assert from "node:assert/strict";
import { writeArtifact, discardArtifact } from "../src/preview/artifacts";
import { inspectArtifact } from "../src/preview/verify";
import { tools, type ToolContext } from "../src/agent/tools";
import { staticTemplate } from "../src/templates/static";

async function smoke() {
  const html = `<!doctype html><html><head><style>html{scroll-behavior:smooth}body{margin:0}main{min-height:2000px}#bottom{margin-top:1200px;display:block}</style></head><body><main><h1 id="size"></h1><button id="first" onclick="document.getElementById('selection').textContent='第一项'">同名标签</button><button id="second" onclick="document.getElementById('selection').textContent='第二项'">同名标签</button><p id="selection"></p><a href="#article">阅读文章</a><p id="article" hidden>文章正文已打开</p><button id="bottom" onclick="document.getElementById('result').textContent='已点击'">底部按钮</button><p id="result"></p></main><script>document.getElementById('size').textContent=window.innerWidth+' × '+window.innerHeight;window.addEventListener('hashchange',()=>document.getElementById('article').hidden=false);</script></body></html>`;
  const files = staticTemplate.files.map((file) => file.path === "index.html" ? {
    ...file,
    content: html.replace('<p id="selection"></p>', '<p hidden>第二项</p><p id="selection"></p>'),
  } : file);
  const id = await writeArtifact(files);
  const state: ToolContext = {
    input: { request: "Browser regression", template: staticTemplate, files, skills: [], diagnostics: [], signal: AbortSignal.timeout(90000) },
    files, revision: 0, builtRevision: 0, verifiedRevision: -1, artifactId: id, finished: null,
  };
  try {
    const desktop = await inspectArtifact(id, AbortSignal.timeout(30000), [
      { kind: "expect_text", text: "1280 × 900" },
      { kind: "click", name: "底部按钮", role: "button" },
      { kind: "expect_text", text: "已点击" },
    ]);
    console.log("Desktop observation", desktop.text.slice(0, 250), desktop.checkedActions);
    assert.deepEqual(desktop.diagnostics, []);
    const mobile = await inspectArtifact(id, AbortSignal.timeout(30000), [
      { kind: "expect_text", text: "390 × 844" },
      { kind: "click", name: "底部按钮", role: "button" },
      { kind: "expect_text", text: "已点击" },
    ], { width: 390, height: 844 });
    assert.deepEqual(mobile.diagnostics, []);

    const inspect = tools.resolve({ id: "inspect_preview", version: 1 });
    const observation = await inspect.execute({}, state) as { elements: { selector: string; name: string }[] };
    assert.ok(observation.elements.some((element) => element.selector === "#second"));
    const session = state.preview;
    await tools.resolve({ id: "list_files", version: 1 }).execute({}, state);
    assert.equal(state.preview, session);
    await inspect.execute({ actions: [{ kind: "click", selector: "#second" }] }, state);
    const retained = await inspect.execute({
      actions: [{ kind: "expect_text", text: "第二项" }, { kind: "click", role: "link", name: "阅读文章" }],
    }, state) as { passed: boolean };
    assert.equal(retained.passed, true);
    const routed = await inspect.execute({ actions: [{ kind: "expect_text", text: "文章正文已打开" }] }, state) as { passed: boolean };
    assert.equal(routed.passed, true);
    const start = performance.now();
    const missing = await inspect.execute({ actions: [{ kind: "expect_text", text: "不存在的标题" }] }, state) as {
      passed: boolean;
      diagnostics: { message: string }[];
      text: string;
    };
    assert.equal(missing.passed, false);
    assert.match(missing.diagnostics[0].message, /第 1 步.*Timeout 2000ms/);
    assert.match(missing.text, /文章正文已打开/);
    assert.ok(performance.now() - start < 5_000, "missing preview text should fail promptly");
    await assert.rejects(
      tools.resolve({ id: "finish_task", version: 1 }).execute({ summary: "Done" }, state),
      /inspect/,
    );
    const reset = await inspect.execute({
      reset: true,
      actions: [{ kind: "expect_hidden", text: "第二项" }, { kind: "expect_hidden", text: "文章正文已打开" }],
    }, state) as { passed: boolean };
    assert.equal(reset.passed, true);
    assert.notEqual(state.preview, session);
    await tools.resolve({ id: "build_project", version: 1 }).execute({}, state);
    assert.equal(state.preview, undefined);
    assert.notEqual(state.artifactId, id);
    console.log("PASS viewport, scrolling, visible text, bounded action failure, link navigation and preview reset");
  } finally {
    await state.preview?.close();
    await discardArtifact(id);
    if (state.artifactId !== id) await discardArtifact(state.artifactId);
  }
}

smoke().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
