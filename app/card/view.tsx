"use client";
import Chat from "@/components/Chat";
import { useEffect, useMemo, useState } from "react";
import Related from "@/components/Related";
import type { Card, Discovery } from "@/types";
import type { Input } from "@/lib/cards";
import ChangeCard from "@/components/ChangeCard";
import Link from "next/link";
import {
  ownerHeaders,
  sessionsChanged,
  rememberSession,
  rememberCard,
  localCard,
} from "@/lib/owner";

/** A session title like a chat app's: the concept and the direction or line chosen. */
function titleOf(q: Input) {
  const c = q.learnedContext?.split(" · 원조 논문:")[0].trim();
  return (q.concept + (c && c !== q.concept ? " · " + c : "")).slice(0, 120);
}
/**
 * The session this search belongs to: the one in the URL (reopened from the left list), or a
 * new one made now; every 탐색하기 is a session. The page makes the ID itself so the search can
 * start at once; the URL gets it without reloading the card.
 */
function useSession(query: Input, given?: string) {
  const [id, put] = useState(given);
  useEffect(() => {
    if (given) return;
    const made = crypto.randomUUID();
    const title = titleOf(query);
    const q = {
      concept: query.concept,
      ...(query.learnedContext ? { context: query.learnedContext } : {}),
      ...(query.lectureId ? { lectureId: query.lectureId } : {}),
      ...(query.demo ? { demo: true } : {}),
    };
    put(made);
    rememberSession({
      id: made,
      title,
      concept: query.concept,
      query: q,
      updatedAt: new Date().toISOString(),
    });
    const url = new URL(location.href);
    url.searchParams.set("session", made);
    history.replaceState(history.state, "", url);
    sessionsChanged();
    fetch("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...ownerHeaders() },
      body: JSON.stringify({ id: made, title, query: q }),
    })
      .then(() => sessionsChanged())
      .catch(() => {});
  }, [given, query]);
  return id;
}
/** A session's finished card: from the server, else this browser's copy. */
async function savedCard(id: string): Promise<Card | null> {
  const r = await fetch("/api/sessions/" + id, {
    headers: ownerHeaders(),
    cache: "no-store",
  }).catch(() => null);
  const d = r?.ok ? await r.json().catch(() => null) : null;
  return (d?.card as Card) || localCard<Card>(id);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const steps = [
  "원조 논문 찾는 중",
  "후속 연구 모으는 중",
  "관계 분석 중",
  "카드 작성 중",
];
const messages: Record<string, string> = {
  "rate-limited": "논문 데이터 요청이 많아요. 잠시 후 다시 시도해 주세요",
  "no-seed":
    "이 개념의 원조 논문을 찾지 못했어요. 영어 이름으로 다시 입력해 보세요",
  "no-followups":
    "발전 경로를 확인할 후속 연구를 찾지 못했어요. 아래 검색 결과를 참고해 주세요",
  "card-failed": "카드를 정리하는 중 문제가 생겼어요. 다시 시도해 주세요",
  model: "논문은 찾았지만 카드 작성에는 서버의 LLM_API_KEY 설정이 필요합니다.",
  upstream: "논문 검색 서비스에 연결하지 못했어요. 잠시 후 다시 시도해 주세요",
};
function message(code: number, reason?: string) {
  if (reason && messages[reason]) return messages[reason];
  return code === 429
    ? messages["rate-limited"]
    : code === 404
      ? messages["no-seed"]
      : code >= 500
        ? messages["card-failed"]
        : messages["no-followups"];
}
type Branch = {
  label: string;
  description: string;
  seed: { id?: string; title: string; year: number | null };
};
const contextOf = (b: Branch) => b.label + " · 원조 논문: " + b.seed.title;
/** When a keyword has several research lines, the student picks one before searching. */
function Branches({ query, branches }: { query: Input; branches: Branch[] }) {
  const href = (context: string) =>
    "/card?" +
    new URLSearchParams({
      concept: query.concept,
      purpose: query.purpose,
      context,
    });
  return (
    <section className="panel">
      <p className="sub text-sm">{query.concept}</p>
      <h1 className="heading mt-1">
        어떤 갈래의 {query.concept}을 찾고 있나요?
      </h1>
      <p className="sub mt-2 text-sm">
        같은 이름으로 서로 다른 연구 흐름이 있어요. 출발 논문을 골라 주세요.
      </p>
      <ul className="mt-6 grid gap-3 sm:grid-cols-3">
        {branches.map((b) => (
          <li key={b.label}>
            <Link
              href={href(contextOf(b))}
              className="block h-full rounded-panel border p-4 hover:border-accent hover:bg-accent/5"
            >
              <strong>{b.label}</strong>
              <span className="sub mt-1 block text-sm">{b.description}</span>
              <span className="mt-3 block font-mono text-xs">
                {b.seed.year ? b.seed.year + " · " : ""}
                {b.seed.title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link className="chip mt-5 inline-block" href={href(query.concept)}>
        구분 없이 찾기
      </Link>
    </section>
  );
}
export default function CardView({
  query,
  session,
}: {
  query: Input;
  session?: string;
}) {
  // Ask which research line first, unless the context is already known.
  const needsBranch = !query.learnedContext && !query.lectureId && !query.demo;
  const [branches, setBranches] = useState<Branch[] | null>(
    needsBranch ? null : [],
  );
  useEffect(() => {
    if (!needsBranch) return;
    const a = new AbortController();
    fetch("/api/branches?concept=" + encodeURIComponent(query.concept), {
      signal: a.signal,
    })
      .then((r) => r.json())
      .then((b) => setBranches(b.branches || []))
      .catch(() => !a.signal.aborted && setBranches([]));
    return () => a.abort();
  }, [needsBranch, query.concept]);
  const ready = branches !== null && branches.length < 2;
  // One line only: search it directly (a stable object, so the card loads once).
  const body = useMemo(
    () =>
      branches?.length === 1
        ? { ...query, learnedContext: contextOf(branches[0]) }
        : query,
    [branches, query],
  );
  if (!ready)
    return branches ? (
      <Branches query={query} branches={branches} />
    ) : (
      <section className="panel" role="status">
        <h1 className="heading">{query.concept}</h1>
        <p className="sub my-6 text-sm">개념의 연구 갈래를 확인하는 중…</p>
      </section>
    );
  return <CardBody query={body} session={session} />;
}
function CardBody({ query, session }: { query: Input; session?: string }) {
  const sessionId = useSession(query, session);
  const [partial, show] = useState<Discovery>();
  const [card, set] = useState<
      Card & { saved?: boolean; stale?: boolean; refreshing?: boolean }
    >(),
    [error, fail] = useState(""),
    [stage, step] = useState(0),
    [retry, again] = useState(0);
  const [waiting, hold] = useState(false);
  useEffect(() => {
    if (!sessionId) return;
    const a = new AbortController();
    const finish = (c: Card) => {
      rememberCard(sessionId, c);
      set(c);
    };
    async function load() {
      fail("");
      show(undefined);
      step(0);
      hold(false);
      // A reopened session shows the card it already has, without a new search.
      if (session && !retry) {
        const saved = await savedCard(sessionId!);
        if (a.signal.aborted) return;
        if (saved) return set(saved);
      }
      const r = await fetch("/api/card", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          ...ownerHeaders(),
        },
        body: JSON.stringify({ ...query, session: sessionId }),
        signal: a.signal,
      });
      if (!r.ok) {
        const body = await r.json().catch(() => null);
        show(body?.discovery);
        return fail(message(r.status, body?.reason));
      }
      if (r.headers.get("content-type")?.includes("application/json"))
        return finish(await r.json());
      const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) throw Error();
        buffer += value;
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop()!;
        for (const chunk of chunks) {
          // ": ping" lines only keep the connection open.
          if (!chunk.startsWith("data: ")) continue;
          const event = JSON.parse(chunk.slice(6));
          if (event.previous) {
            set({ ...event.previous, refreshing: true });
            continue;
          }
          if (event.stage !== undefined) step(event.stage);
          else {
            if (event.status === 200) return finish(event.data);
            show(event.data?.discovery);
            return fail(message(event.status, event.data?.reason));
          }
        }
      }
    }
    /**
     * The stream can drop on a long search (proxies, a phone going to sleep) while the
     * server keeps working and stores the card in the session: wait for it there.
     */
    async function recover() {
      hold(true);
      for (let i = 0; i < 48 && !a.signal.aborted; i++) {
        await sleep(5000);
        const saved = await savedCard(sessionId!);
        if (saved && !a.signal.aborted) {
          hold(false);
          return finish(saved);
        }
      }
      if (!a.signal.aborted) {
        hold(false);
        fail("카드를 받지 못했어요. 다시 시도해 주세요.");
      }
    }
    load().catch(() => {
      if (!a.signal.aborted) recover();
    });
    return () => a.abort();
  }, [query, retry, sessionId, session]);
  if (error)
    return (
      <>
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
        {partial && <Related data={partial} partial />}
      </>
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
        <p className="sub -mt-3 mb-4 text-xs">
          {waiting
            ? "연결이 잠시 끊겼지만 서버에서 계속 만드는 중이에요. 완성되면 바로 보여 드릴게요."
            : "처음 찾는 개념은 1~3분쯤 걸려요. 다 만들어지면 왼쪽 탐색 기록에 저장돼요."}
        </p>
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
      {card.refreshing && (
        <p role="status" className="sub mb-3">
          저장된 결과 · 최근 연구를 확인하고 있습니다.
        </p>
      )}
      {card.stale && (
        <p role="status" className="sub mb-3">
          갱신하지 못해 이전 탐색 결과를 표시합니다.
        </p>
      )}
      {card.saved && (
        <p className="mb-4 rounded-panel bg-accent/5 px-4 py-3 text-sm font-semibold text-accent">
          저장된 데모 결과
          {card.curated
            ? " · arXiv 초록을 바탕으로 직접 정리한 흐름입니다. 역할은 해설용이며 인용·채택 신호는 미확인 상태입니다."
            : ""}
        </p>
      )}
      {card.discovery?.seedSource === "fallback" && (
        <p className="sub mb-4">
          원조를 확정할 수 없어 검색 결과에서 출발 논문 후보를 선택했습니다.
        </p>
      )}
      <ChangeCard card={card} />
      {card.discovery && <Related data={card.discovery} />}
      <Chat query={{ ...query, demo: !!card.saved }} sessionId={sessionId} />
    </>
  );
}
