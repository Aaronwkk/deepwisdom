import Link from "next/link";
import { ModelSettings } from "@/components/model-settings";

export default function ModelPage() {
  return (
    <main className="admin-page model-page">
      <header className="admin-header">
        <div>
          <Link href="/">← 工作空间</Link>
          <h1>模型与令牌</h1>
          <p>配置平台 Agent 使用的 DeepSeek 模型。</p>
        </div>
      </header>
      <ModelSettings />
    </main>
  );
}
