"use client";
import { useState, useEffect } from "react";
import type { Card, Role } from "@/types";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Cite, EvidencePanel } from "./Evidence";
const colors: Record<Role, string> = {
  원조: "bg-origin",
  전환점: "bg-turn",
  표준: "bg-standard",
  최전선: "bg-frontier",
};
export function Badge({ role }: { role: Role }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-semibold">
      <i className={"size-2 rounded-full " + colors[role]} />
      {role}
    </span>
  );
}
const labels = {
  background: "연구 배경",
  setup: "실험 조건",
  baseline: "비교 대상",
  results: "정량 근거",
  limitations: "한계와 과제",
};
export function Summary({ row }: { row: Card["layer4"][number] }) {
  return (
    <table className="mt-3 w-full table-fixed text-left text-sm leading-6">
      <tbody>
        {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
          <tr key={k} className="border-t">
            <th className="w-24 bg-canvas px-3 py-3 align-top font-medium">
              {labels[k]}
            </th>
            <td className="p-3">
              {row.summary[k]}
              {k === "limitations" && row.limitationSource && (
                <span className="sub">
                  {" "}
                  ·{" "}
                  {row.limitationSource === "review"
                    ? "리뷰어 지적"
                    : "저자 자기 보고"}
                </span>
              )}
              <Cite ids={row.evidenceIds} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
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
  const active = l.terms.find((t) => t.term === term);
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
        <Layer number={3} title="어떤 흐름이었나?">
          {timeline.map((n) => (
            <p key={n.paperId}>
              {n.year} · {n.title}
            </p>
          ))}
        </Layer>
        <Layer number={4} title="근거 논문 보기">
          {timeline.map((n) => (
            <section className="mb-8" key={n.paperId}>
              <Badge role={n.role} /> <span className="sub">{n.year}</span>
              <h3 className="mt-2 font-mono font-bold">{n.title}</h3>
              <Summary row={layer4.find((r) => r.paperId === n.paperId)!} />
            </section>
          ))}
        </Layer>
      </article>
      {children}
    </EvidencePanel>
  );
}
