"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Plus, Trash2, PanelLeft, X } from "lucide-react";
import {
  ownerHeaders,
  sessionHref,
  localSessions,
  forgetSession,
} from "@/lib/owner";

type Session = {
  id: string;
  title: string;
  concept?: string;
  query?: Record<string, string | boolean | undefined>;
  updatedAt: string;
};

/** When a session was last used, as a group heading. */
function group(iso: string) {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  return days < 1 ? "오늘" : days < 2 ? "어제" : days < 7 ? "지난 7일" : "이전";
}

/**
 * Every search (탐색하기) is a session, listed here with its title like a chat app: click to
 * reopen the timeline and its chat, or delete it. "새 탐색" starts again from the home page.
 */
export default function SessionSidebar() {
  const [sessions, list] = useState<Session[]>([]),
    [local, warn] = useState(""),
    [open, toggle] = useState(false);
  const current = useSearchParams().get("session");
  const path = usePathname();
  /** The server's list, with this browser's copy filling in what the server lost. */
  async function refresh() {
    const r = await fetch("/api/sessions", { headers: ownerHeaders() }).catch(
      () => null,
    );
    const data = r?.ok ? await r.json().catch(() => null) : null;
    const server: Session[] = data?.sessions || [];
    const ids = new Set(server.map((x) => x.id));
    list(
      [...server, ...localSessions().filter((x) => !ids.has(x.id))].sort(
        (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      ),
    );
    const body = data || (r ? await r.json().catch(() => null) : null);
    warn(
      data?.stored === "local"
        ? "서버에 DATABASE_URL이 없어 이 브라우저에만 기록이 남아요."
        : body?.stored === "error"
          ? "DB 주소는 있지만 연결하지 못했어요: " + (body.detail || "")
          : !r
            ? "서버에 연결하지 못했어요."
            : "",
    );
  }
  useEffect(() => {
    refresh();
    const on = () => refresh();
    window.addEventListener("diffin-sessions", on);
    return () => window.removeEventListener("diffin-sessions", on);
  }, []);
  useEffect(() => toggle(false), [path, current]);
  async function remove(id: string) {
    if (!confirm("이 탐색 기록과 질문 내용을 삭제할까요? 되돌릴 수 없어요."))
      return;
    const r = await fetch("/api/sessions/" + id, {
      method: "DELETE",
      headers: ownerHeaders(),
    });
    // A session only this browser still has is gone from the server already (404).
    if (!r.ok && r.status !== 404) return alert("삭제하지 못했어요.");
    forgetSession(id);
    list((s) => s.filter((x) => x.id !== id));
    if (id === current) location.href = "/";
  }
  const groups = sessions.reduce<Record<string, Session[]>>((acc, s) => {
    (acc[group(s.updatedAt)] ||= []).push(s);
    return acc;
  }, {});
  return (
    <>
      <button
        aria-label="탐색 기록 열기"
        className="fixed bottom-5 left-4 z-30 rounded-full border bg-paper p-3 shadow-md lg:hidden"
        onClick={() => toggle(true)}
      >
        <PanelLeft size={18} />
      </button>
      <aside
        className={
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r bg-paper transition-transform lg:translate-x-0 " +
          (open ? "translate-x-0 shadow-xl" : "-translate-x-full")
        }
      >
        <div className="flex items-center justify-between px-4 pb-2 pt-5">
          <Link href="/" className="text-lg font-extrabold tracking-tight">
            Diffin
          </Link>
          <button
            aria-label="닫기"
            className="sub lg:hidden"
            onClick={() => toggle(false)}
          >
            <X size={18} />
          </button>
        </div>
        <div className="px-3">
          <Link
            href="/"
            className="chip flex w-full items-center justify-center gap-1"
          >
            <Plus size={14} />새 탐색
          </Link>
        </div>
        <nav className="mt-3 flex-1 overflow-y-auto px-2 pb-4">
          {Object.entries(groups).map(([g, rows]) => (
            <div key={g} className="mb-3">
              <p className="sub px-2 pb-1 text-[11px] font-semibold">{g}</p>
              {rows.map((s) => (
                <div
                  key={s.id}
                  className={
                    "group flex items-center gap-1 rounded-panel px-2 py-1.5 text-sm " +
                    (s.id === current ? "bg-accent/10" : "hover:bg-canvas")
                  }
                >
                  <Link
                    href={sessionHref(s.id, s.query)}
                    className="min-w-0 flex-1"
                    title={s.title}
                  >
                    <span className="block truncate">{s.title}</span>
                  </Link>
                  <button
                    aria-label={s.title + " 삭제"}
                    className="sub shrink-0 opacity-0 hover:text-ink group-hover:opacity-100 focus:opacity-100"
                    onClick={() => remove(s.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          ))}
          {!sessions.length && (
            <p className="sub px-2 text-xs">
              탐색하기를 누르면 여기에 기록이 쌓여요.
            </p>
          )}
        </nav>
        {local && <p className="sub border-t px-4 py-3 text-[11px]">{local}</p>}
      </aside>
      {open && (
        <button
          aria-label="닫기"
          className="fixed inset-0 z-30 bg-ink/20 lg:hidden"
          onClick={() => toggle(false)}
        />
      )}
    </>
  );
}
