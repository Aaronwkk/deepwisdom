"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

export function ProjectDeleteDialog({ project, onClose, onDeleted }: {
  project: { id: string; name: string };
  onClose: () => void;
  onDeleted: (projectId: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function confirmDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? "删除失败，请重试。");
      }
      dialog.current?.close();
      onDeleted(project.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "删除失败，请重试。");
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="project-delete-dialog"
      aria-labelledby="project-delete-title"
      aria-describedby="project-delete-description"
      onClose={onClose}
      onCancel={(event) => { if (pending) event.preventDefault(); }}
    >
      <form onSubmit={confirmDelete}>
        <h2 id="project-delete-title">删除项目</h2>
        <p id="project-delete-description">
          确定永久删除「{project.name}」？所有版本、草稿和任务记录都会一起删除。
        </p>
        {error && <p className="project-delete-error" role="alert">{error}</p>}
        <div className="project-delete-actions">
          <button type="button" onClick={() => dialog.current?.close()} disabled={pending}>取消</button>
          <button type="submit" className="project-delete-confirm" disabled={pending}>
            {pending ? "正在删除…" : "确认删除"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
