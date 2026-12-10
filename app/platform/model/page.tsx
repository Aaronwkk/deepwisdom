import Link from "next/link";
import { ModelSettings } from "@/components/model-settings";

export default function ModelPage() {
  return (
    <main className="admin-page model-page">
      <header className="admin-header">
        <div>
          <Link href="/">← 工作空间</Link>
          <h1>模型与令牌</h1>
          <p>默认可体验本地演示。添加令牌后，浏览器会直接请求 DeepSeek 生成代码，令牌保存在当前标签页的会话中。</p>
          <p>可在 DeepSeek 开放平台创建 API 令牌。 <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">打开 DeepSeek API Keys ↗</a></p>
        </div>
      </header>
      <ModelSettings />
    </main>
  );
}
