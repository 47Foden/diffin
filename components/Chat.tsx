"use client";
import { useEffect, useRef, useState } from "react";
import { MessageCircle, ArrowUp, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import type { Input } from "@/lib/cards";
import {
  ownerId,
  ownerHeaders,
  sessionsChanged,
  localChat,
  rememberChat,
  localSessions,
  touchSession,
} from "@/lib/owner";

type Turn = { role: "user" | "assistant"; content: string };

function Answer({ text }: { text: string }) {
  return (
    <div className="text-sm leading-relaxed">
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
          th: (p) => <th {...p} className="border bg-paper px-2 py-1" />,
          td: (p) => <td {...p} className="border px-2 py-1" />,
          ul: (p) => <ul {...p} className="my-1 list-disc pl-5" />,
          ol: (p) => <ol {...p} className="my-1 list-decimal pl-5" />,
          p: (p) => <p {...p} className="my-1.5" />,
          pre: (p) => (
            <pre
              {...p}
              className="my-2 overflow-x-auto rounded bg-ink p-3 text-xs text-paper"
            />
          ),
          code: ({ className, children, ...p }) =>
            /language-/.test(className || "") ? (
              <code {...p} className={className}>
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
 * A general chatbot in a panel on the right: any question, answered by the LLM with the
 * card as background. Its messages belong to this search's session (left list).
 */
export default function Chat({
  query,
  sessionId,
}: {
  query: Input;
  sessionId?: string;
}) {
  const [open, toggle] = useState(false),
    [turns, set] = useState<Turn[]>([]),
    [question, edit] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    toggle(window.matchMedia("(min-width: 1280px)").matches);
  }, []);
  // Wide screens keep the panel beside the page; the page makes room for it.
  useEffect(() => {
    document.documentElement.classList.toggle("chat-open", open);
    return () => document.documentElement.classList.remove("chat-open");
  }, [open]);
  useEffect(() => {
    if (!sessionId) return;
    // The server copy, or this browser's when the server has none.
    fetch("/api/sessions/" + sessionId, { headers: ownerHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => {
        const local = localChat(sessionId);
        set(d?.messages?.length ? d.messages : local);
      });
  }, [sessionId]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [turns]);

  async function ask(text: string) {
    if (busy || !text.trim() || !sessionId) return;
    wait(true);
    fail("");
    edit("");
    const before = turns;
    const asked: Turn = { role: "user", content: text };
    set([...before, asked, { role: "assistant", content: "" }]);
    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: ownerId(),
          sessionId,
          question: text,
          card: query,
          title: localSessions().find((x) => x.id === sessionId)?.title,
          history: before.slice(-16),
        }),
      });
      if (!r.ok || !r.body) throw Error(await r.text());
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let content = "";
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        content += chunk.value;
        set([...before, asked, { role: "assistant", content }]);
      }
      rememberChat(sessionId, [
        ...before,
        asked,
        { role: "assistant", content },
      ]);
      touchSession(sessionId);
      sessionsChanged();
    } catch (e) {
      set([...before, asked]);
      fail(e instanceof Error && e.message ? e.message : "다시 시도해 주세요.");
    } finally {
      wait(false);
    }
  }

  if (!open)
    return (
      <button
        onClick={() => toggle(true)}
        className="primary fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-full px-5 shadow-lg"
      >
        <MessageCircle size={18} />
        질문하기
      </button>
    );
  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[400px] flex-col border-l bg-paper shadow-xl xl:shadow-none">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <MessageCircle className="text-accent" size={18} />
          질문하기
        </h2>
        <button
          aria-label="질문하기 닫기"
          className="sub"
          onClick={() => toggle(false)}
        >
          <X size={18} />
        </button>
      </header>
      <div
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
        aria-live="polite"
      >
        {!turns.length && (
          <p className="sub pt-8 text-center text-sm">
            개념, 의미, 수식, 논문 내용 등 무엇이든 물어보세요.
          </p>
        )}
        {turns.map((t, i) =>
          t.role === "user" ? (
            <p
              key={i}
              className="ml-auto w-fit max-w-[85%] whitespace-pre-line rounded-panel bg-accent/10 px-3.5 py-2 text-sm"
            >
              {t.content}
            </p>
          ) : (
            <div key={i} className="rounded-panel bg-canvas px-3.5 py-2">
              {t.content ? (
                <Answer text={t.content} />
              ) : (
                <span className="sub text-sm">답변 작성 중…</span>
              )}
            </div>
          ),
        )}
        {error && (
          <p
            role="alert"
            className="rounded-panel bg-frontier/10 px-3 py-2 text-sm"
          >
            {error}
          </p>
        )}
        <div ref={end} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(question.trim());
        }}
        className="flex items-end gap-2 border-t p-3"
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
          placeholder={
            sessionId
              ? "메시지를 입력하세요 (Shift+Enter 줄바꿈)"
              : "세션을 준비하는 중…"
          }
          className="flex-1 resize-none"
        />
        <button
          className="primary"
          aria-label="질문 보내기"
          disabled={!question.trim() || busy || !sessionId}
        >
          <ArrowUp size={18} />
        </button>
      </form>
    </aside>
  );
}
