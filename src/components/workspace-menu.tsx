"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export function WorkspaceMenu({ isAdmin }: { isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="workspace-menu" ref={menu}>
      <button
        type="button"
        className="workspace-menu-trigger"
        ref={trigger}
        aria-label="个人空间"
        aria-expanded={open}
        aria-controls={open ? "workspace-menu-links" : undefined}
        onClick={() => setOpen(!open)}
      >
        <span className="avatar" aria-hidden="true">我</span>
        <span className="workspace-menu-label">个人空间</span>
        <span aria-hidden="true">⌄</span>
      </button>
      {open && (
        <nav id="workspace-menu-links" className="workspace-menu-links" aria-label="个人空间">
          <Link href="/platform/skills" onClick={() => setOpen(false)}>平台 Skills</Link>
          <Link href="/platform/model" onClick={() => setOpen(false)}>模型与令牌</Link>
          {isAdmin && <Link href="/admin" onClick={() => setOpen(false)}>管理后台</Link>}
        </nav>
      )}
    </div>
  );
}
