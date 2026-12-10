"use client";

import { useEffect, useState, type FormEvent } from "react";
import { clearModelToken, deepseekSettings, saveDeepseekSettings } from "../agent/model-settings";

export function ModelSettings() {
  const [settings, setSettings] = useState<ReturnType<typeof deepseekSettings>>();
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    try { setSettings(deepseekSettings()); }
    catch (reason) { setError((reason as Error).message); }
  }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    setError("");
    setNotice("");
    try {
      saveDeepseekSettings(settings.model, token);
      setToken("");
      setSettings(deepseekSettings());
      setNotice("模型设置已保存。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存设置失败。");
    }
  }

  function clear() {
    try {
      clearModelToken();
      setToken("");
      setSettings(deepseekSettings());
      setError("");
      setNotice("已切换到本地演示。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "清除令牌失败。");
    }
  }

  if (!settings) return <p role={error ? "alert" : "status"}>{error || "正在读取模型设置…"}</p>;
  return (
    <section className="catalog-detail model-form">
      <h2>DeepSeek</h2>
      <form onSubmit={save}>
        <label>
          模型名称
          <input required pattern="deepseek-[a-z0-9\-]+" maxLength={80} value={settings.model}
            onChange={(event) => setSettings({ ...settings, model: event.target.value })} />
        </label>
        <label>
          API 令牌
          <input type="password" autoComplete="new-password" maxLength={512} value={token}
            placeholder={settings.hasToken ? "留空沿用此标签页的令牌" : "输入 DeepSeek API 令牌"}
            onChange={(event) => setToken(event.target.value)} />
        </label>
        {error && <p role="alert" className="login-error">{error}</p>}
        {notice && <p role="status" className="admin-notice">{notice}</p>}
        <div className="workspace-actions">
          <button className="primary">保存设置</button>
          {settings.hasToken && <button type="button" className="subtle" onClick={clear}>清除令牌</button>}
        </div>
      </form>
    </section>
  );
}
