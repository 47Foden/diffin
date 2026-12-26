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
      }),
    )
    .catch([]),
});

/** How many related papers the card shows. */
export const RELATED_MAX = 4;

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
    "related-ko-v3-" +
    hash(
      head.map((p) => p.id).join(",") +
        "|" +
        timeline.map((t) => t.paperId).join(","),
    );
  let lines = await get<Record<string, { ko: string; why: string }>>(key, 30);
  if (!lines) {
    const out = await callJSON(
      "각 논문의 초록만 근거로 쓴다. ko: 이 논문이 무엇을 했는지 한국어 한 문장(35자 이내). " +
        "why: timeline(학생이 보는 발전 흐름)과 함께 읽으면 좋은 이유 한국어 한 문장(40자 이내, 예: 'Swin의 창 기반 attention을 검출로 넓힌 연구라 비교하기 좋음'). 근거가 없으면 빈 문자열. 비유 금지. {items:[{id,ko,why}]}",
      JSON.stringify({
        timeline: timeline.map(({ year, title }) => ({ year, title })),
        papers: head.map(({ title, year, abstract, reasons }, i) => ({
          id: "P" + (i + 1),
          title,
          year,
          signals: reasons || [],
          abstract: abstract.slice(0, 1200),
        })),
      }),
      relatedSchema,
    );
    if (!out) return papers;
    lines = Object.fromEntries(
      head.flatMap((p, i) => {
        const r = out.items.find((x) => x.id === "P" + (i + 1));
        return r && (r.ko.trim() || r.why.trim())
          ? [
              [
                p.id,
                {
                  ko: r.ko.trim().slice(0, 60),
                  why: r.why.trim().slice(0, 70),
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
        }
      : p;
  });
}
