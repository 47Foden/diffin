"use client";
import { SelectionGuide } from "./SignalBadges";
import { useState, useEffect } from "react";
import type { Card, Role } from "@/types";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Cite, EvidencePanel } from "./Evidence";
import { Badge, Summary } from "./PaperSummary";
import Timeline from "./Timeline";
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
/** Mini timeline on top; the first paper is open, the rest show one line until chosen. */
function Papers({ card }: { card: Card }) {
  const { timeline, layer4 } = card;
  const [open, setOpen] = useState(timeline[0]?.paperId || "");
  const abstractOf = (id: string) =>
    card.evidences.find((e) => e.paperId === id && e.type === "paper")?.text;
  function go(id: string) {
    setOpen(id);
    requestAnimationFrame(() =>
      document
        .getElementById("paper-" + id)
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }
  return (
    <>
      <ol
        className="mb-6 flex items-start overflow-x-auto pb-1"
        aria-label="논문 흐름"
      >
        {timeline.map((n, i) => (
          <li key={n.paperId} className="flex min-w-[88px] flex-1 items-start">
            <button
              onClick={() => go(n.paperId)}
              aria-current={open === n.paperId}
              className="group flex w-full flex-col items-center gap-1.5 text-xs"
            >
              <span className="flex w-full items-center">
                <i className={"h-px flex-1 " + (i ? "bg-line" : "")} />
                <i
                  className={
                    "size-3.5 rounded-full ring-2 ring-paper group-aria-[current=true]:ring-accent/40 " +
                    roleDot[n.role]
                  }
                />
                <i
                  className={
                    "h-px flex-1 " + (i < timeline.length - 1 ? "bg-line" : "")
                  }
                />
              </span>
              <strong>{n.year}</strong>
              <span className="sub">{n.role}</span>
            </button>
          </li>
        ))}
      </ol>
      {timeline.map((n) => {
        const row = layer4.find((r) => r.paperId === n.paperId);
        const expanded = open === n.paperId;
        return (
          <section
            id={"paper-" + n.paperId}
            className="scroll-mt-4 border-t py-4"
            key={n.paperId}
          >
            <button
              className="w-full text-left"
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? "" : n.paperId)}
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
                  className={
                    "ml-auto text-muted " + (expanded ? "rotate-180" : "")
                  }
                />
              </span>
              <span
                className="mt-2 block truncate font-mono text-sm font-bold"
                title={n.title}
              >
                {n.title}
              </span>
              {!expanded && (
                <span className="sub mt-1 block text-sm">
                  {row?.oneLineKo || n.changed}
                </span>
              )}
            </button>
            {expanded && <Summary row={row} abstract={abstractOf(n.paperId)} />}
          </section>
        );
      })}
    </>
  );
}
const roleDot: Record<Role, string> = {
  원조: "bg-origin",
  전환점: "bg-turn",
  표준: "bg-standard",
  최전선: "border-2 border-dashed border-frontier bg-paper",
};
export default function ChangeCard({
  card,
  children,
}: {
  card: Card;
  children?: React.ReactNode;
}) {
  const { concept, layer1, layer2: l, timeline, layer4 } = card;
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
        {l && (
          <Layer number={2} title="왜 바뀌었나?">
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
        <Layer number={3} title="어떤 흐름이었나?">
          <Timeline nodes={timeline} card={card} />
        </Layer>
        <Layer number={4} title="근거 논문 보기">
          <Papers card={card} />
        </Layer>
      </article>
      <SelectionGuide
        provider={card.discovery?.provider}
        curated={card.curated}
      />
      {children}
    </EvidencePanel>
  );
}
