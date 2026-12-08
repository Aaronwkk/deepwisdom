"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function Login() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: form.get("userId"),
          password: form.get("password"),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      router.push("/admin");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "登录失败。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <a className="brand" href="/">
        <span className="brand-mark">a</span>atoms
      </a>
      <form className="login-card" onSubmit={submit}>
        <p className="eyebrow">WORKSPACE ADMINISTRATION</p>
        <h1>登录管理空间</h1>
        <label htmlFor="userId">账号</label>
        <input id="userId" name="userId" autoComplete="username" required />
        <label htmlFor="password">密码</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        {error && (
          <p role="alert" className="login-error">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "正在登录…" : "登录"}
        </button>
        <a href="/">返回工作空间</a>
      </form>
    </main>
  );
}
