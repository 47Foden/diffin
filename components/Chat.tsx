"use client";
import { useState, useEffect } from "react";
import { MessageCircle, ArrowUp } from "lucide-react";
import { Cite } from "./Evidence";
import type { Input } from "@/lib/cards";
type Turn = { role: "user" | "assistant"; content: string };
export default function Chat({ query }: { query: Input }) {
  const key = "diffin-chat:" + JSON.stringify(query);
  const [history, set] = useState<Turn[]>([]),
    [question, edit] = useState(""),
    [pending, update] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    try {
      const data = JSON.parse(sessionStorage.getItem(key) || "[]");
      if (Array.isArray(data)) set(data);
    } catch {}
  }, [key]);
  async function ask(text: string) {
    if (busy || !text.trim()) return;
    wait(true);
    fail("");
    edit("");
    const turns: Turn[] = [...history, { role: "user", content: text }];
    set(turns);
    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...query,
          question: text,
          history: history.slice(-6),
        }),
      });
      if (!r.ok) throw Error(await r.text());
      const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
      let content = "";
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        content += chunk.value;
        update(content);
      }
      const next: Turn[] = [...turns, { role: "assistant", content }];
      set(next);
      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {}
    } catch (e) {
      set(history);
      edit(text);
      fail(e instanceof Error ? e.message : "다시 시도해 주세요.");
    } finally {
      update("");
      wait(false);
    }
  }
  return (
    <details className="panel mt-6">
      <summary className="font-semibold">
        <MessageCircle className="mr-2 inline text-accent" size={18} />이 카드에
        대해 질문하기
      </summary>
      <div className="my-4 space-y-3" aria-live="polite">
        {[
          ...history,
          ...(busy
            ? [{ role: "assistant", content: pending || "답변 작성 중…" }]
            : []),
        ].map((turn, i) => (
          <p
            className={
              "w-fit max-w-[92%] whitespace-pre-line rounded-panel px-4 py-3 " +
              (turn.role === "user" ? "ml-auto bg-accent/5" : "bg-canvas")
            }
            key={i}
          >
            {turn.role === "user"
              ? turn.content
              : turn.content
                  .split(/(\[E\d+\])/)
                  .map((part, j) =>
                    /^\[E\d+\]$/.test(part) ? (
                      <Cite key={j} ids={[part.slice(1, -1)]} />
                    ) : (
                      part
                    ),
                  )}
          </p>
        ))}
      </div>
      <p role="alert" className="sub">
        {error}
      </p>
      <div className="my-3 flex flex-wrap gap-2">
        {["이 방법의 단점은?", "강의 내용과 가장 다른 점은?"].map((q) => (
          <button
            key={q}
            disabled={busy}
            className="chip"
            onClick={() => ask(q)}
          >
            {q}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(question.trim());
        }}
        className="flex gap-2"
      >
        <input
          aria-label="후속 질문"
          value={question}
          maxLength={2000}
          onChange={(e) => edit(e.target.value)}
          placeholder="카드 내용에 대해 물어보세요"
        />
        <button
          className="primary"
          aria-label="질문 보내기"
          disabled={!question.trim() || busy}
        >
          <ArrowUp size={18} />
        </button>
      </form>
    </details>
  );
}
