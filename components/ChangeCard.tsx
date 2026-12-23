"use client";
import { SelectionGuide } from "./SignalBadges";
import { useState, useEffect } from "react";
import type { Card, Role } from "@/types";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Cite, EvidencePanel } from "./Evidence";
import { Badge, Summary } from "./PaperSummary";
import SignalBadges from "./SignalBadges";
function Layer({
  title,
  number,
  children,
}: {
  title: string;
  number: number;
  children: React.ReactNode;
}) {
  const [open, toggle] = useState(false),
    key = "diffin-depth-" + number;
  useEffect(() => {
    try {
      toggle(localStorage.getItem(key) === "1");
    } catch {}
  }, [key]);
  return (
    <section className="border-t">
      <button
        className="flex w-full items-center gap-4 py-5 text-left font-semibold"
        aria-expanded={open}
        onClick={() => {
          toggle(!open);
          try {
            localStorage.setItem(key, open ? "0" : "1");
          } catch {}
        }}
      >
        <span className="text-sm text-accent">0{number}</span>
        {title}
        <ChevronDown
          size={18}
          className={"ml-auto " + (open ? "rotate-180" : "")}
        />
      </button>
      {open && <div className="pb-6">{children}</div>}
    </section>
  );
}
const roleLine: Record<Role, string> = {
  원조: "border-origin",
  전환점: "border-turn",
  표준: "border-standard",
  최전선: "border-dashed border-frontier",
};
/** The development timeline, always visible; each step jumps to its paper below. */
function Flow({ card }: { card: Card }) {
  const go = (id: string) =>
    document
      .getElementById("paper-" + id)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  const lecture = card.evidences.find((e) => e.type === "lecture");
  return (
    <section className="border-t pt-6">
      <h2 className="mb-1 text-lg font-bold">발전 흐름</h2>
      <p className="sub mb-5 text-sm">
        {lecture ? "강의 p." + lecture.page + "에서 출발 · " : ""}
        연도순 {card.timeline.length}편 · 누르면 아래 논문 정리로 이동해요
      </p>
      <ol className="flex snap-x gap-3 overflow-x-auto pb-2">
        {card.timeline.map((n, i) => {
          const row = card.layer4.find((r) => r.paperId === n.paperId);
          return (
            <li
              key={n.paperId}
              className="relative min-w-[150px] flex-1 snap-start"
            >
              {i < card.timeline.length - 1 && (
                <i className="absolute left-[calc(50%+10px)] top-[9px] h-px w-[calc(100%-8px)] bg-line" />
              )}
              <button
                onClick={() => go(n.paperId)}
                className="w-full text-left"
              >
                <span className="mb-3 flex justify-center">
                  <i
                    className={
                      "relative z-10 size-[18px] rounded-full border-[3px] bg-paper " +
                      roleLine[n.role]
                    }
                  />
                </span>
                <span
                  className={
                    "block h-full rounded-panel border-t-4 bg-canvas p-3 hover:bg-accent/5 " +
                    roleLine[n.role]
                  }
                >
                  <span className="flex items-center gap-2">
                    <strong>{n.year}</strong>
                    <Badge role={n.role} />
                  </span>
                  <span
                    className="mt-2 line-clamp-2 font-mono text-xs font-semibold"
                    title={n.title}
                  >
                    {n.title}
                  </span>
                  <span className="sub mt-2 line-clamp-3 block text-xs">
                    {row?.oneLineKo || n.changed}
                  </span>
                  {n.relaxed && (
                    <span className="sub mt-2 inline-block rounded bg-line/60 px-1.5 text-[11px]">
                      근거 약함
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
/** One digest per paper, in timeline order. */
function Papers({ card }: { card: Card }) {
  const [closed, setClosed] = useState<string[]>([]);
  const first = (id: string, type: string) =>
    card.evidences.find((e) => e.paperId === id && e.type === type);
  return (
    <section className="mt-8 border-t pt-6">
      <h2 className="mb-4 text-lg font-bold">논문별 정리</h2>
      {card.timeline.map((n) => {
        const row = card.layer4.find((r) => r.paperId === n.paperId);
        const open = !closed.includes(n.paperId);
        const url = first(n.paperId, "paper")?.url;
        const quotes = card.evidences.filter(
          (e) => e.type === "citation" && e.paperId === n.paperId,
        );
        return (
          <article
            id={"paper-" + n.paperId}
            key={n.paperId}
            className="mb-4 scroll-mt-4 rounded-panel border p-4 sm:p-5"
          >
            <button
              className="w-full text-left"
              aria-expanded={open}
              onClick={() =>
                setClosed(
                  open
                    ? [...closed, n.paperId]
                    : closed.filter((x) => x !== n.paperId),
                )
              }
            >
              <span className="flex items-center gap-2">
                <Badge role={n.role} />
                <span className="sub">{n.year}</span>
                {n.relaxed && (
                  <span className="sub rounded bg-line/60 px-2 text-xs">
                    근거 약함
                  </span>
                )}
                <ChevronDown
                  size={16}
                  className={"ml-auto text-muted " + (open ? "rotate-180" : "")}
                />
              </span>
              <span className="mt-2 block font-mono text-sm font-bold">
                {n.title}
              </span>
            </button>
            {open && (
              <>
                <Summary row={row} abstract={first(n.paperId, "paper")?.text} />
                <div className="mt-4 border-t pt-3">
                  <SignalBadges signals={n.signals} />
                </div>
                {quotes.slice(0, 2).map((e) => (
                  <blockquote
                    className="sub mt-3 border-l-2 pl-3 text-xs"
                    key={e.id}
                  >
                    {e.text}
                  </blockquote>
                ))}
                {url && /^https:\/\//.test(url) && (
                  <div className="mt-3 flex gap-4 text-sm text-accent">
                    <a href={url} target="_blank" rel="noreferrer">
                      논문 원문 ↗
                    </a>
                    {url.startsWith("https://arxiv.org/abs/") && (
                      <a
                        target="_blank"
                        rel="noreferrer"
                        href={
                          "https://www.alphaxiv.org/abs/" +
                          encodeURIComponent(url.split("/").pop()!)
                        }
                      >
                        alphaXiv ↗
                      </a>
                    )}
                  </div>
                )}
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}
export default function ChangeCard({
  card,
  children,
}: {
  card: Card;
  children?: React.ReactNode;
}) {
  const { concept, layer1, layer2: l } = card;
  const [choice, select] = useState<boolean>(),
    [term, pick] = useState("");
  const active = l?.terms.find((t) => t.term === term);
  const pages = card.evidences.filter(
    (e) => e.type === "lecture" && e.page === active?.lecturePage,
  );
  return (
    <EvidencePanel items={card.evidences}>
      <article className="panel mx-auto max-w-[960px] pb-2 sm:px-9">
        <p className="mb-5 mt-2 text-sm font-medium text-muted">
          강의에서 배운 {concept}, 지금도 그대로 쓸까?
        </p>
        <h1 className="heading mb-9 leading-snug sm:leading-snug">
          {layer1.text}
          <Cite ids={layer1.evidenceIds} />
        </h1>
        <Flow card={card} />
        <Papers card={card} />
        {l && (
          <Layer number={2} title="핵심 변화 한눈에 · 왜 바뀌었나?">
            <div className="grid items-center gap-3 md:grid-cols-[1fr_auto_1fr]">
              <div className="h-full rounded-panel bg-canvas p-5">
                <strong className="sub">기존 문제</strong>
                <p className="mt-2">
                  {l.problem}
                  <Cite ids={l.evidenceIds} />
                </p>
              </div>
              <ArrowRight className="mx-auto rotate-90 text-accent md:rotate-0" />
              <div className="h-full rounded-panel bg-accent/5 p-5">
                <strong className="text-sm text-accent">해결 원리</strong>
                <p className="mt-2">
                  {l.solution}
                  <Cite ids={l.evidenceIds} />
                </p>
              </div>
            </div>
            <div className="my-4 flex flex-wrap gap-2">
              {l.terms.map((t) => (
                <button
                  key={t.term}
                  aria-expanded={term === t.term}
                  onClick={() => pick(term === t.term ? "" : t.term)}
                  className="chip"
                >
                  {t.term}
                </button>
              ))}
            </div>
            {active && (
              <aside className="panel mb-4">
                {active.desc}
                <Cite ids={l.evidenceIds} />
                {active.lecturePage && (
                  <p>
                    강의 p.{active.lecturePage}에서 보기
                    <Cite ids={pages.map((e) => e.id)} />
                  </p>
                )}
              </aside>
            )}
            <div className="border-t pt-4">
              <strong>확인 문제</strong>
              <p className="my-2">
                {l.quiz.question}
                <Cite ids={l.evidenceIds} />
              </p>
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  className="chip mr-2 aria-pressed:border-accent aria-pressed:text-accent"
                  aria-pressed={choice === v}
                  onClick={() => select(v)}
                >
                  {v ? "O" : "X"}
                </button>
              ))}
              {choice !== undefined && (
                <p role="status" className="mt-3">
                  {choice === l.quiz.answer
                    ? "정답이에요."
                    : "다시 생각해 보세요."}{" "}
                  {l.quiz.explain}
                  <Cite ids={l.evidenceIds} />
                </p>
              )}
            </div>
          </Layer>
        )}
      </article>
      <SelectionGuide
        provider={card.discovery?.provider}
        curated={card.curated}
      />
      {children}
    </EvidencePanel>
  );
}
