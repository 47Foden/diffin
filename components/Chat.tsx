"use client";
import { useEffect, useRef, useState } from "react";
import { MessageCircle, ArrowUp, Plus, Trash2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import type { Input } from "@/lib/cards";

type Turn = { role: "user" | "assistant"; content: string };
type Session = {
  id: string;
  title: string;
  concept?: string;
  updatedAt: string;
};

/** A random ID per browser: its sessions are stored under it (no sign-in). */
function owner() {
  try {
    let id = localStorage.getItem("diffin-owner");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("diffin-owner", id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function Answer({ text }: { text: string }) {
  return (
    <div className="prose-chat text-sm leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          a: (p) => (
            <a
              {...p}
              target="_blank"
              rel="noreferrer"
              className="text-accent underline"
            />
          ),
          table: (p) => (
            <div className="my-2 overflow-x-auto">
              <table {...p} className="w-full border text-left text-xs" />
            </div>
          ),
          th: (p) => <th {...p} className="border bg-canvas px-2 py-1" />,
          td: (p) => <td {...p} className="border px-2 py-1" />,
          ul: (p) => <ul {...p} className="my-1 list-disc pl-5" />,
          ol: (p) => <ol {...p} className="my-1 list-decimal pl-5" />,
          p: (p) => <p {...p} className="my-1.5" />,
          code: ({ className, children, ...p }) =>
            /language-/.test(className || "") ? (
              <code
                {...p}
                className={
                  "block overflow-x-auto rounded bg-ink p-3 text-xs text-paper " +
                  className
                }
              >
                {children}
              </code>
            ) : (
              <code
                {...p}
                className="rounded bg-line/50 px-1 font-mono text-xs"
              >
                {children}
              </code>
            ),
          h1: (p) => <h3 {...p} className="mt-3 font-bold" />,
          h2: (p) => <h3 {...p} className="mt-3 font-bold" />,
          h3: (p) => <h4 {...p} className="mt-2 font-semibold" />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

/**
 * A general chatbot beside the card: any question, answered by the OpenAI model with the
 * card as background. Every visit opens a new chat; earlier chats are listed, can be reopened
 * and deleted.
 */
export default function Chat({ query }: { query: Input }) {
  const me = useRef("");
  const [sessions, list] = useState<Session[]>([]),
    [current, open] = useState<string | null>(null),
    [turns, set] = useState<Turn[]>([]),
    [question, edit] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [local, warnLocal] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const headers = () => ({ "x-diffin-owner": me.current });

  async function refresh() {
    const r = await fetch("/api/chat/sessions", { headers: headers() }).catch(
      () => null,
    );
    if (!r?.ok) return;
    const data = await r.json();
    list(data.sessions || []);
    warnLocal(data.stored === "local");
  }
  useEffect(() => {
    me.current = owner();
    refresh();
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [turns]);

  function fresh() {
    if (busy) return;
    open(null);
    set([]);
    fail("");
  }
  async function load(id: string) {
    if (busy) return;
    fail("");
    const r = await fetch("/api/chat/sessions/" + id, { headers: headers() });
    if (!r.ok) return fail("대화를 불러오지 못했어요.");
    open(id);
    set((await r.json()).messages);
  }
  async function remove(id: string) {
    if (busy || !confirm("이 대화를 삭제할까요? 되돌릴 수 없어요.")) return;
    const r = await fetch("/api/chat/sessions/" + id, {
      method: "DELETE",
      headers: headers(),
    });
    if (!r.ok) return fail("삭제하지 못했어요.");
    if (current === id) fresh();
    list((s) => s.filter((x) => x.id !== id));
  }
  async function ask(text: string) {
    if (busy || !text.trim()) return;
    wait(true);
    fail("");
    edit("");
    const before = turns;
    set([
      ...before,
      { role: "user", content: text },
      { role: "assistant", content: "" },
    ]);
    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: me.current,
          ...(current ? { sessionId: current } : {}),
          question: text,
          card: query,
        }),
      });
      const id = r.headers.get("X-Session-Id");
      if (id && id !== current) open(id);
      if (!r.ok || !r.body) throw Error(await r.text());
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let content = "";
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        content += chunk.value;
        set([
          ...before,
          { role: "user", content: text },
          { role: "assistant", content },
        ]);
      }
      refresh();
    } catch (e) {
      set(before);
      edit(text);
      fail(e instanceof Error && e.message ? e.message : "다시 시도해 주세요.");
    } finally {
      wait(false);
    }
  }

  return (
    <section className="panel mt-6">
      <h2 className="mb-4 flex items-center gap-2 font-semibold">
        <MessageCircle className="text-accent" size={18} />
        질문하기
        <span className="sub text-xs font-normal">
          개념·의미·수식 등 무엇이든 물어보세요
        </span>
      </h2>
      <div className="grid gap-4 md:grid-cols-[200px_1fr]">
        <nav className="space-y-1 md:border-r md:pr-3">
          <button
            className="chip mb-2 w-full justify-center"
            onClick={fresh}
            disabled={busy}
          >
            <Plus size={14} className="mr-1 inline" />새 채팅
          </button>
          {sessions.map((s) => (
            <div
              key={s.id}
              className={
                "group flex items-center gap-1 rounded-panel px-2 py-1.5 text-sm " +
                (s.id === current ? "bg-accent/10" : "hover:bg-canvas")
              }
            >
              <button
                className="min-w-0 flex-1 text-left"
                onClick={() => load(s.id)}
              >
                <span className="block truncate">{s.title}</span>
                {s.concept && (
                  <span className="sub block truncate text-[11px]">
                    {s.concept}
                  </span>
                )}
              </button>
              <button
                aria-label="대화 삭제"
                className="sub shrink-0 opacity-60 hover:text-ink hover:opacity-100"
                onClick={() => remove(s.id)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {!sessions.length && (
            <p className="sub px-2 text-xs">아직 대화 기록이 없어요</p>
          )}
          {local && (
            <p className="sub px-2 pt-2 text-[11px]">
              DB가 연결되지 않아 서버 임시 저장소에 저장 중이에요.
            </p>
          )}
        </nav>
        <div className="flex min-h-[320px] flex-col">
          <div
            className="max-h-[560px] flex-1 space-y-3 overflow-y-auto pr-1"
            aria-live="polite"
          >
            {turns.map((t, i) =>
              t.role === "user" ? (
                <p
                  key={i}
                  className="ml-auto w-fit max-w-[85%] whitespace-pre-line rounded-panel bg-accent/10 px-4 py-2.5 text-sm"
                >
                  {t.content}
                </p>
              ) : (
                <div
                  key={i}
                  className="max-w-[95%] rounded-panel bg-canvas px-4 py-2.5"
                >
                  {t.content ? (
                    <Answer text={t.content} />
                  ) : (
                    <span className="sub text-sm">답변 작성 중…</span>
                  )}
                </div>
              ),
            )}
            <div ref={end} />
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-frontier">
              {error}
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(question.trim());
            }}
            className="mt-3 flex items-end gap-2"
          >
            <textarea
              aria-label="질문"
              rows={2}
              value={question}
              maxLength={4000}
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  ask(question.trim());
                }
              }}
              placeholder="메시지를 입력하세요 (Shift+Enter 줄바꿈)"
              className="flex-1 resize-none"
            />
            <button
              className="primary"
              aria-label="질문 보내기"
              disabled={!question.trim() || busy}
            >
              <ArrowUp size={18} />
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
