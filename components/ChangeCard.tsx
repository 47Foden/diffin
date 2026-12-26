"use client";
import { SelectionGuide } from "./SignalBadges";
import { useState, useEffect } from "react";
import type { TimelineNode, Card, Role } from "@/types";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Cite, EvidencePanel } from "./Evidence";
import { Badge, Summary } from "./PaperSummary";
import { scopeLabel, domainLabel } from "./JevBars";
import PaperVisual, { usePaperVisual, VisualLoading } from "./PaperVisual";
import ReasonDrawer, { type Reason } from "./ReasonDrawer";

const roleWhy: Record<Role, string> = {
  원조: "개념을 처음 제안한 원조 논문",
  전환점: "흐름을 바꾼 전환점 논문",
  표준: "많이 인용되며 표준이 된 논문",
  최전선: "최근 1~2년의 최전선 논문",
};
/** Why a timeline step was picked, from the checks the pipeline already ran. */
export function stepReason(t: TimelineNode, timeline: TimelineNode[]): Reason {
  const prev = timeline.find((x) => x.paperId === t.cites?.previous);
  const reasons = [roleWhy[t.role]];
  if (t.cites?.origin && t.role !== "원조")
    reasons.push("원조 논문을 직접 인용");
  if (prev) reasons.push(prev.year + " " + prev.role + " 논문을 인용");
  if (t.similarity !== undefined && t.role !== "원조")
    reasons.push(
      "원조 논문과 내용 유사도 " + Math.round(t.similarity * 100) + "%",
    );
  if (t.scope?.fits !== undefined && t.scope.fits >= 0.5)
    reasons.push("알고 싶은 방향과 일치");
  return {
    title: t.title,
    year: t.year,
    reasons,
    ...(t.jev ? { jev: t.jev } : {}),
    ...(t.scope && t.role !== "원조" ? { scope: t.scope } : {}),
  };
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
const roleLine: Record<Role, string> = {
  원조: "border-origin",
  전환점: "border-turn",
  표준: "border-standard",
  최전선: "border-dashed border-frontier",
};
/** Checked citation links of a timeline step: the origin and the closest earlier step. */
function CiteLinks({
  node,
  timeline,
  inline = false,
}: {
  node: TimelineNode;
  timeline: TimelineNode[];
  inline?: boolean;
}) {
  const prev = timeline.find((x) => x.paperId === node.cites?.previous);
  const chip =
    "rounded px-1.5 text-[11px] " +
    (inline ? "mr-2 inline-block py-0.5 text-xs " : "mt-1 block w-fit ");
  return (
    <>
      {node.cites?.origin && (
        <span className={chip + "bg-standard/15 text-standard"}>
          ✓ 원조 논문 인용
        </span>
      )}
      {prev && (
        <span className={chip + "bg-turn/15 text-turn"}>
          ✓ {prev.year} {prev.role} 논문 인용
        </span>
      )}
    </>
  );
}
/** Every step side by side: its key principle and what it changed over the step before. */
function Compare({
  card,
  selected,
  choose,
}: {
  card: Card;
  selected: string;
  choose: (id: string) => void;
}) {
  const rows = card.timeline.map((t) => {
    const d = card.layer4.find((x) => x.paperId === t.paperId);
    const ok = d && !d.auto;
    const changed = t.changed && !/^출발점/.test(t.changed) ? t.changed : "";
    return {
      t,
      principle: (ok && (d.principle || d.beforeAfter?.after)) || "",
      advances: (ok && d.advances?.length
        ? d.advances
        : [ok ? d.oneLineKo || "" : "", changed]
            .filter(Boolean)
            .slice(0, 1)) as string[],
      part: ok ? d.beforeAfter?.changedPart : "",
    };
  });
  const cell = "border-t px-3 py-2.5 align-top";
  return (
    <section className="mt-6">
      <h3 className="sub mb-2 text-xs font-semibold">
        논문별 핵심 원리와 발전 사항
      </h3>
      <div className="overflow-x-auto rounded-panel border">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="bg-canvas text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-semibold">연도·역할</th>
              <th className="px-3 py-2 font-semibold">논문</th>
              <th className="px-3 py-2 font-semibold">핵심 개념(원리)</th>
              <th className="px-3 py-2 font-semibold">주요 변경·발전 사항</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, principle, advances, part }, i) => (
              <tr
                key={t.paperId}
                onClick={() => choose(t.paperId)}
                className={
                  "cursor-pointer hover:bg-accent/5 " +
                  (t.paperId === selected ? "bg-accent/5" : "")
                }
              >
                <td className={cell + " whitespace-nowrap"}>
                  <strong>{t.year}</strong>
                  <span className="mt-1 block">
                    <Badge role={t.role} />
                  </span>
                </td>
                <td className={cell + " max-w-[200px] font-mono text-xs"}>
                  {t.title}
                </td>
                <td className={cell}>
                  {principle || <span className="sub">—</span>}
                </td>
                <td className={cell}>
                  {part && (
                    <span className="mb-1 inline-block rounded bg-accent/10 px-1.5 text-xs text-accent">
                      {i ? "바뀐 부분 · " : "제안 · "}
                      {part}
                    </span>
                  )}
                  {advances.length ? (
                    <ul className="list-disc space-y-0.5 pl-4">
                      {advances.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  ) : (
                    <span className="sub">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
/** The development timeline comes first; choosing a step shows that paper's digest below. */
function Lineage({ card }: { card: Card }) {
  const [selected, select] = useState(card.timeline[0]?.paperId || "");
  const lecture = card.evidences.find((e) => e.type === "lecture");
  const n = card.timeline.find((x) => x.paperId === selected);
  const row = card.layer4.find((r) => r.paperId === selected);
  const first = (id: string, type: string) =>
    card.evidences.find((e) => e.paperId === id && e.type === type);
  const url = n && first(n.paperId, "paper")?.url;
  const quotes = card.evidences.filter(
    (e) => e.type === "citation" && e.paperId === selected,
  );
  const visual = usePaperVisual(selected, {
    title: n?.title,
    abstract: n ? first(n.paperId, "paper")?.text : undefined,
    arxivId: n?.arxivId,
  });
  const [why, explain] = useState<Reason | null>(null);
  function choose(id: string) {
    select(id);
    requestAnimationFrame(() =>
      document
        .getElementById("paper-detail")
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
    );
  }
  return (
    <>
      <section className="border-t pt-6">
        <h2 className="mb-1 text-lg font-bold">발전 흐름</h2>
        <p className="sub mb-5 text-sm">
          {lecture ? "강의 p." + lecture.page + "에서 출발 · " : ""}
          연도순 {card.timeline.length}편 · 논문을 누르면 아래에 정리가 열려요
        </p>
        {card.focus && (
          <div className="-mt-2 mb-5 rounded-panel border border-accent/30 bg-accent/5 px-4 py-3 text-sm">
            <span className="font-semibold text-accent">알고 싶은 방향</span> ·{" "}
            {card.focus.aspect}
            {card.focus.domain && (
              <span className="ml-2 rounded bg-paper px-1.5 text-xs">
                {domainLabel[card.focus.domain]}
              </span>
            )}
            <span className="sub mt-1 block text-xs">
              방향 검색어 ·{" "}
              {card.focus.queries.map((q) => (
                <code key={q} className="mr-1.5 rounded bg-paper px-1">
                  {q}
                </code>
              ))}
              · 방향에 맞는 논문을 우선 골랐어요
            </span>
          </div>
        )}
        {card.definition && (
          <p className="sub -mt-3 mb-5 text-xs">
            판정 기준 정의 · <span className="text-ink">{card.definition}</span>
          </p>
        )}
        <ol className="flex snap-x gap-3 overflow-x-auto pb-2" role="tablist">
          {card.timeline.map((t, i) => {
            const r = card.layer4.find((x) => x.paperId === t.paperId);
            const on = t.paperId === selected;
            return (
              <li
                key={t.paperId}
                className="relative min-w-[150px] flex-1 snap-start"
              >
                {i < card.timeline.length - 1 && (
                  <i className="absolute left-[calc(50%+10px)] top-[9px] h-px w-[calc(100%-8px)] bg-line" />
                )}
                <button
                  role="tab"
                  aria-selected={on}
                  onClick={() => choose(t.paperId)}
                  className="w-full text-left"
                >
                  <span className="mb-3 flex justify-center">
                    <i
                      className={
                        "relative z-10 size-[18px] rounded-full border-[3px] bg-paper " +
                        roleLine[t.role] +
                        (on ? " ring-4 ring-accent/25" : "")
                      }
                    />
                  </span>
                  <span
                    className={
                      "block h-full rounded-panel border-t-4 p-3 " +
                      roleLine[t.role] +
                      (on
                        ? " bg-paper shadow-md ring-1 ring-accent/40"
                        : " bg-canvas hover:bg-accent/5")
                    }
                  >
                    <span className="flex items-center gap-2">
                      <strong>{t.year}</strong>
                      <Badge role={t.role} />
                    </span>
                    <span
                      className="mt-2 line-clamp-2 font-mono text-xs font-semibold"
                      title={t.title}
                    >
                      {t.title}
                    </span>
                    <span className="sub mt-2 line-clamp-3 block text-xs">
                      {r?.oneLineKo || t.changed}
                    </span>
                    {t.similarity !== undefined && t.role !== "원조" && (
                      <span className="mt-2 flex items-center gap-1.5 text-[11px]">
                        <span className="sub">유사도</span>
                        <span className="h-1.5 flex-1 rounded-full bg-line">
                          <span
                            className="block h-full rounded-full bg-accent"
                            style={{
                              width: Math.round(t.similarity * 100) + "%",
                            }}
                          />
                        </span>
                        <span className="font-mono">
                          {Math.round(t.similarity * 100)}
                        </span>
                      </span>
                    )}
                    {t.scope && t.role !== "원조" && (
                      <span
                        className={
                          "mt-2 block w-fit rounded px-1.5 text-[11px] " +
                          (t.scope.kind === "core"
                            ? "bg-standard/15 text-standard"
                            : "bg-frontier/15 text-frontier")
                        }
                      >
                        {scopeLabel[t.scope.kind]} ·{" "}
                        {domainLabel[t.scope.domain]}
                      </span>
                    )}
                    {t.scope?.fits !== undefined && t.role !== "원조" && (
                      <span
                        className={
                          "mt-1 block w-fit rounded px-1.5 text-[11px] " +
                          (t.scope.fits >= 0.5
                            ? "bg-accent/15 text-accent"
                            : "bg-line/60 text-muted")
                        }
                      >
                        {t.scope.fits >= 0.5 ? "방향 일치" : "방향과 거리 있음"}
                        {t.scope.source === "jev"
                          ? " " + Math.round(t.scope.fits * 100) + "%"
                          : ""}
                      </span>
                    )}
                    {t.cites && t.role !== "원조" && (
                      <CiteLinks node={t} timeline={card.timeline} />
                    )}
                    {t.relaxed && (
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
        <Compare card={card} selected={selected} choose={choose} />
      </section>
      {n && (
        <section
          id="paper-detail"
          role="tabpanel"
          className="mt-6 scroll-mt-4 rounded-panel border p-4 sm:p-6"
        >
          <span className="flex flex-wrap items-center gap-2">
            <Badge role={n.role} />
            <span className="sub">{n.year}</span>
            {n.relaxed && (
              <span className="sub rounded bg-line/60 px-2 text-xs">
                근거 약함
              </span>
            )}
          </span>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
            <h3 className="font-mono text-base font-bold">{n.title}</h3>
            <button
              className="chip shrink-0 text-xs"
              onClick={() => explain(stepReason(n, card.timeline))}
            >
              이 논문이 추천된 이유
            </button>
          </div>
          {row?.oneLineKo && !row.auto && visual.status === "ready" && (
            <p className="mt-2 font-semibold leading-relaxed">
              {row.oneLineKo}
            </p>
          )}
          {visual.status === "loading" ? (
            <VisualLoading />
          ) : visual.status === "ready" ? (
            <PaperVisual v={visual.v} />
          ) : (
            <>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-panel bg-frontier/10 px-4 py-3 text-sm">
                <span>그림·표로 정리하지 못했어요 · {visual.error}</span>
                <button className="chip" onClick={visual.retry}>
                  다시 시도
                </button>
              </div>
              <Summary row={row} abstract={first(n.paperId, "paper")?.text} />
            </>
          )}
          {quotes.slice(0, 2).map((e) => (
            <blockquote className="sub mt-3 border-l-2 pl-3 text-xs" key={e.id}>
              {e.text}
            </blockquote>
          ))}
          {url && /^https:\/\//.test(url) && (
            <div className="mt-3 flex gap-4 text-sm text-accent">
              <a href={url} target="_blank" rel="noreferrer">
                논문 원문 ↗
              </a>
            </div>
          )}
        </section>
      )}
      <ReasonDrawer item={why} close={() => explain(null)} />
    </>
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
        <h1 className="heading mb-2 mt-2 leading-snug sm:leading-snug">
          {concept} 발전 흐름 · 연구 동향
        </h1>
        <p className="sub mb-9 text-base">
          {card.timeline.length > 1 &&
            card.timeline[0].year +
              "년 원조 논문부터 " +
              card.timeline[card.timeline.length - 1].year +
              "년까지 " +
              card.timeline.length +
              "편"}
          {!/출발점에서|의 출발점$/.test(layer1.text) && (
            <span className="mt-1 block text-ink">
              {layer1.text}
              <Cite ids={layer1.evidenceIds} />
            </span>
          )}
        </p>
        <Lineage card={card} />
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
