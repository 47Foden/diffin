import { z } from "zod";
import { callJSON } from "../llm";
import { get, set, hash } from "../cache";
import type { Paper, RelatedPaper, Citation, Scope, Focus } from "@/types";
import { scopeOf } from "./scope";
import { fitOf } from "./focus";

/** Why a paper is in the list, so the reader knows how much to trust it. */
export function reason(p: Paper, followups: Citation[]): RelatedPaper["why"] {
  const c = followups.find((f) => f.paper.id === p.id);
  if (!c) return "keyword";
  if (
    c.proposedBy === "similar" ||
    c.proposedBy === "recent" ||
    c.proposedBy === "survey"
  )
    return "similar";
  if (c.proposedBy === "graph")
    return c.paper.refs?.length ? "cites" : "similar";
  if (c.proposedBy === "llm") return c.cites ? "cites" : "llm-unverified";
  return c.cites === false ? "llm-unverified" : "cites";
}

const relatedSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        ko: z.string().catch(""),
        why: z.string().catch(""),
        builds_on: z.string().catch(""),
        advance: z.string().catch(""),
        trend: z.string().catch(""),
      }),
    )
    .catch([]),
});

/** How many related papers the card shows. */
export const RELATED_MAX = 6;

type Step = { paperId: string; year: number; role: string; title: string };
/**
 * The few papers worth reading next to the timeline, and why, computed from data: one that
 * cites a timeline step, fits the student's direction, improves the mechanism, is recent or
 * is cited a lot. Applications and papers in a field the student did not ask for drop out.
 */
export function pickRelated(
  papers: RelatedPaper[],
  followups: Citation[],
  timeline: Step[],
  scopes: Record<string, Scope> = {},
  focus?: Focus | null,
  now = new Date().getFullYear(),
  max = RELATED_MAX,
): RelatedPaper[] {
  const byId = new Map(followups.map((c) => [c.paper.id, c]));
  const rows = papers.flatMap((p) => {
    const c = byId.get(p.id);
    const sc = scopes[p.id];
    const kind = scopeOf(sc);
    if (kind === "application") return [];
    const fit = fitOf(focus, sc);
    if (
      focus?.domain &&
      sc &&
      (fit ?? 1) < 0.5 &&
      sc.domain !== "general" &&
      sc.domain !== focus.domain
    )
      return [];
    const refs = c?.paper.refs || [];
    const step = [...timeline].reverse().find((t) => refs.includes(t.paperId));
    const perYear = p.citationCount / Math.max(1, now - p.year + 1);
    const reasons: string[] = [];
    if (step)
      reasons.push(
        step.role === "원조"
          ? "원조 논문을 인용"
          : step.year + " " + step.role + " 논문을 인용",
      );
    if (focus && (fit ?? 0) >= 0.5) reasons.push("알고 싶은 방향과 일치");
    if (kind === "core") reasons.push("메커니즘 자체를 개선");
    if (p.year >= now - 1) reasons.push("최근 1~2년 연구");
    if (perYear >= 100)
      reasons.push("많이 인용됨 · " + p.citationCount.toLocaleString() + "회");
    const score =
      (step ? 2 : 0) +
      (focus && (fit ?? 0) >= 0.5 ? 1.5 : 0) +
      (kind === "core" ? 0.5 : 0) +
      (p.year >= now - 1 ? 0.5 : 0) +
      0.3 * Math.log10(perYear + 1);
    return [{ p: { ...p, reasons }, score }];
  });
  return rows
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((r) => r.p);
}

/**
 * One Korean line on what each paper did and one on why to read it with the timeline,
 * written from the abstract alone (short aliases P1…: models do not copy S2 IDs).
 */
export async function describeRelated(
  papers: RelatedPaper[],
  timeline: Step[] = [],
) {
  const head = papers.slice(0, 6).filter((p) => p.abstract);
  if (!head.length || !process.env.LLM_API_KEY) return papers;
  const key =
    "related-ko-v4-" +
    hash(
      head.map((p) => p.id).join(",") +
        "|" +
        timeline.map((t) => t.paperId).join(","),
    );
  type Line = {
    ko: string;
    why: string;
    buildsOn: string;
    advance: string;
    trend: string;
  };
  let lines = await get<Record<string, Line>>(key, 30);
  if (!lines) {
    const out = await callJSON(
      "각 논문의 초록만 근거로, 학생이 보는 발전 흐름(timeline)과 이 논문의 관계를 구체적으로 쓴다. 모두 한국어, 고유명사는 원문 표기, 비유 금지, 근거가 없으면 빈 문자열. " +
        "ko: 이 논문이 무엇을 했는지 한 문장(40자 이내). " +
        "builds_on: 이 논문이 이어받은 논문과 그 요소(timeline 논문이면 그 제목·연도를 써라, 예: 'Swin Transformer(2021)의 창 기반 attention'). " +
        "advance: 그것을 어떻게 발전시켰고 무엇이 나아졌는지 한 문장(50자 이내). " +
        "trend: 이 논문이 나온 연구 동향 한 문장(40자 이내, 예: '비전 Transformer를 검출·분할로 넓히는 흐름'). " +
        "why: 타임라인과 함께 읽으면 좋은 이유 한 문장(40자 이내). {items:[{id,ko,builds_on,advance,trend,why}]}",
      JSON.stringify({
        timeline: timeline.map(({ year, title, role }) => ({
          year,
          title,
          role,
        })),
        papers: head.map(({ title, year, abstract, reasons }, i) => ({
          id: "P" + (i + 1),
          title,
          year,
          signals: reasons || [],
          abstract: abstract.slice(0, 1500),
        })),
      }),
      relatedSchema,
    );
    if (!out) return papers;
    const clip = (x: string, n: number) => x.trim().slice(0, n);
    lines = Object.fromEntries(
      head.flatMap((p, i) => {
        const r = out.items.find((x) => x.id === "P" + (i + 1));
        return r && (r.ko.trim() || r.advance.trim())
          ? [
              [
                p.id,
                {
                  ko: clip(r.ko, 80),
                  why: clip(r.why, 80),
                  buildsOn: clip(r.builds_on, 90),
                  advance: clip(r.advance, 100),
                  trend: clip(r.trend, 80),
                },
              ],
            ]
          : [];
      }),
    );
    await set(key, lines);
  }
  return papers.map((p) => {
    const l = lines![p.id];
    return l
      ? {
          ...p,
          ...(l.ko ? { ko: l.ko } : {}),
          ...(l.why ? { whyRead: l.why } : {}),
          ...(l.buildsOn ? { buildsOn: l.buildsOn } : {}),
          ...(l.advance ? { advance: l.advance } : {}),
          ...(l.trend ? { trend: l.trend } : {}),
        }
      : p;
  });
}
