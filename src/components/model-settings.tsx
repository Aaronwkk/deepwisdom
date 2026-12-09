"use client";

import { useEffect, useState } from "react";

type Settings = { model: string; hasToken: boolean };
const endpoint = "/api/platform/model";

export function ModelSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setSettings(data);
      } catch (reason) {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : "无法读取模型配置。");
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const replacement = token.trim();
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: settings.model, ...(replacement && { token: replacement }) }),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      setSettings({ model: settings.model.trim(), hasToken: settings.hasToken || Boolean(replacement) });
      setToken("");
      setNotice("配置已保存，将用于接下来开始的任务。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法保存模型配置。");
    } finally {
      setBusy(false);
    }
  }

  if (!settings) return error
    ? <p role="alert" className="login-error">{error}</p>
    : <p role="status">正在读取模型配置…</p>;

  return (
    <section className="catalog-detail model-form">
      <h2>DeepSeek</h2>
      <form onSubmit={save}>
        <label>
          模型名称
          <input
            required
            pattern="deepseek-[a-z0-9\-]+"
            maxLength={80}
            value={settings.model}
            disabled={busy}
            onChange={(event) => setSettings({ ...settings, model: event.target.value })}
          />
        </label>
        <label>
          API 令牌
          <input
            type="password"
            autoComplete="new-password"
            maxLength={512}
            value={token}
            disabled={busy}
            placeholder={settings.hasToken ? "留空沿用已配置的令牌" : "输入 DeepSeek API 令牌"}
            onChange={(event) => setToken(event.target.value)}
          />
        </label>
        {error && <p role="alert" className="login-error">{error}</p>}
        {notice && <p role="status" className="admin-notice">{notice}</p>}
        <button className="primary" disabled={busy}>{busy ? "正在保存…" : "保存配置"}</button>
      </form>
    </section>
  );
}
