"use client";
import Chat from "@/components/Chat";
import { useEffect, useState } from "react";
import type { Card } from "@/types";
import type { Input } from "@/lib/cards";
import ChangeCard from "@/components/ChangeCard";
import Link from "next/link";
const steps = [
  "원조 논문 찾는 중",
  "후속 연구 모으는 중",
  "관계 분석 중",
  "카드 작성 중",
];
function message(code: number) {
  return code === 429
    ? "논문 데이터 요청이 많아요. 잠시 후 다시 시도해 주세요"
    : code === 404
      ? "이 개념의 원조 논문을 찾지 못했어요. 영어 이름으로 다시 입력해 보세요"
      : "근거가 충분한 자료를 찾지 못했어요";
}
export default function CardView({ query }: { query: Input }) {
  const [card, set] = useState<Card & { saved?: boolean }>(),
    [error, fail] = useState(""),
    [stage, step] = useState(0),
    [retry, again] = useState(0);
  useEffect(() => {
    const a = new AbortController();
    async function load() {
      fail("");
      step(0);
      const r = await fetch("/api/card", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(query),
        signal: a.signal,
      });
      if (!r.ok) return fail(message(r.status));
      if (r.headers.get("content-type")?.includes("application/json"))
        return set(await r.json());
      const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) throw Error();
        buffer += value;
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop()!;
        for (const chunk of chunks) {
          const event = JSON.parse(chunk.slice(6));
          if (event.stage !== undefined) step(event.stage);
          else
            return event.status === 200
              ? set(event.data)
              : fail(message(event.status));
        }
      }
    }
    load().catch(() => {
      if (!a.signal.aborted)
        fail("서버 연결이 끊어졌습니다. 다시 시도해 주세요.");
    });
    return () => a.abort();
  }, [query, retry]);
  if (error)
    return (
      <div role="alert" className="panel space-y-4">
        <p>{error}</p>
        <div className="flex gap-3">
          <button className="primary" onClick={() => again(retry + 1)}>
            다시 시도
          </button>
          <Link className="chip self-center" href="/">
            다른 개념 찾기
          </Link>
        </div>
      </div>
    );
  if (!card)
    return (
      <section className="panel" role="status">
        <h1 className="heading">{query.concept}</h1>
        <ol className="my-6 flex flex-wrap gap-3 text-sm">
          {steps.map((text, i) => (
            <li
              key={i}
              className={
                i === stage ? "font-semibold text-accent" : "text-muted"
              }
            >
              {i ? "→ " : ""}
              {text}
            </li>
          ))}
        </ol>
        {[1, 2, 3].map((x) => (
          <div
            key={x}
            className="my-4 h-12 animate-pulse rounded-panel bg-line"
          />
        ))}
      </section>
    );
  return (
    <>
      {card.saved && (
        <p className="mb-4 rounded-panel bg-accent/5 px-4 py-3 text-sm font-semibold text-accent">
          저장된 데모 결과
          {card.curated
            ? " · arXiv 초록을 바탕으로 직접 정리한 흐름입니다. 역할은 해설용이며 인용·채택 신호는 미확인 상태입니다."
            : ""}
        </p>
      )}
      <ChangeCard card={card}>
        <Chat query={{ ...query, demo: !!card.saved }} />
      </ChangeCard>
    </>
  );
}
