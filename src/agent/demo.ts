import type { SourceFile } from "../core/contracts";
import { locateSelectedText } from "../projects/selection";
import { AgentError } from "./model";
import type { RunContext } from "./context";

const taskApp = `import { useState, type FormEvent } from "react";

export default function App() {
  const [tasks, setTasks] = useState<{ id: number; text: string; done: boolean }[]>([]);
  const [text, setText] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);

  function addTask(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    setTasks([...tasks, { id: Date.now(), text: text.trim(), done: false }]);
    setText("");
  }

  return (
    <main>
      <h1 data-edit-id="title">我的任务清单</h1>
      <p data-edit-id="description">添加待办、标记完成，然后筛选未完成任务。</p>
      <form onSubmit={addTask}>
        <label htmlFor="task">新任务</label>
        <input id="task" value={text} onChange={(event) => setText(event.target.value)} />
        <button type="submit">添加任务</button>
      </form>
      <label><input type="checkbox" checked={onlyOpen} onChange={(event) => setOnlyOpen(event.target.checked)} /> 仅显示未完成</label>
      <ul>
        {tasks.filter((task) => !onlyOpen || !task.done).map((task) => (
          <li key={task.id}>
            <label>
              <input type="checkbox" checked={task.done} onChange={() =>
                setTasks(tasks.map((item) => item.id === task.id ? { ...item, done: !item.done } : item))
              } />
              {task.text}
            </label>
          </li>
        ))}
      </ul>
    </main>
  );
}
`;

const taskStyles = `* { box-sizing: border-box; }
body { margin: 0; background: #edf3ec; color: #203429; font-family: system-ui, sans-serif; }
main { max-width: 660px; margin: 48px auto; padding: 36px; border: 1px solid #d1e1d2; border-radius: 24px; background: white; }
h1 { margin: 0; font-size: clamp(1.9rem, 5vw, 2.8rem); }
p { color: #4c6657; }
form { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 24px 0 15px; }
input, button { font: inherit; }
input[type=text], #task { flex: 1; min-width: 130px; padding: 9px; border: 1px solid #8faa99; border-radius: 8px; }
button { padding: 9px 14px; border: 0; border-radius: 8px; background: #285c40; color: white; cursor: pointer; }
li { margin-block: 10px; }
@media (max-width: 700px) { main { margin: 16px; padding: 24px; } }
`;

export function demoCandidate(context: RunContext): { files: SourceFile[]; summary: string; initial: boolean } {
  if (context.request.kind !== "generate") throw new Error("演示任务类型无效。");
  const { request, selection } = context.request;
  const label = request.match(/[「“"]([^」”"\n]{1,100})[」”"]/)?.[1];
  const id = selection?.elementId ?? "title";
  if (label) {
    const target = locateSelectedText(context.files, id);
    const text = label.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
      .replaceAll("{", "&#123;").replaceAll("}", "&#125;");
    return {
      files: context.files.map((file) => file.path === target.path
        ? { ...file, content: file.content.slice(0, target.start) + text + file.content.slice(target.end) } : file),
      summary: selection ? "已更新选中的文本。" : "已更新页面标题。",
      initial: false,
    };
  }
  if (context.template.id === "react-vite" && context.files.find(({ path }) => path === "src/App.tsx")?.content ===
    context.template.files.find(({ path }) => path === "src/App.tsx")?.content &&
    /待办|任务清单|todo|to-do/i.test(request)) {
    return {
      files: context.files.map((file) => {
        if (file.path === "src/App.tsx") return { ...file, content: taskApp };
        if (file.path === "src/styles.css") return { ...file, content: taskStyles };
        return file;
      }),
      summary: "已加载待办清单示例，可以添加任务、标记完成和筛选。",
      initial: true,
    };
  }
  throw new AgentError("DEMO_REQUEST_UNSUPPORTED", "本地演示支持生成待办清单或修改带引号的标题、点选文本。");
}
