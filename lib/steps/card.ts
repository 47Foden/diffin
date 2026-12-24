import { z } from "zod";
import type {
  Card,
  Evidence,
  TimelineNode,
  Purpose,
  PaperDigest,
} from "@/types";
import { callJSON } from "../llm";
import type { research } from "../pipeline";
import explainers from "@/data/explainers.json";
const text = z.string().trim().min(1),
  ids = z.array(text);
const short = z.string().trim();
const list = z.array(short).max(5).default([]);
const output = z.object({
  layer1: z.object({ text, evidenceIds: ids }),
  layer2: z
    .object({
      problem: text,
      solution: text,
      terms: z
        .array(
          z.object({
            term: text,
            desc: text,
            lecturePage: z.number().int().nullable().optional(),
          }),
        )
        .max(5)
        .default([]),
      quiz: z.object({ question: text, answer: z.boolean(), explain: text }),
      evidenceIds: ids,
    })
    .nullable(),
  layer4: z.array(
    z.object({
      paperId: text,
      role: z.enum(["원조", "전환점", "표준", "최전선"]),
      tldrEn: short.default(""),
      oneLineKo: short.default(""),
      flow: z
        .object({
          background: short,
          steps: z.array(short).max(5).default([]),
          conclusion: short,
        })
        .nullable()
        .optional(),
      beforeAfter: z
        .object({ before: short, after: short, changedPart: short })
        .nullable()
        .optional(),
      keyNumbers: z
        .array(
          z.object({
            metric: short,
            baseline: z.number().nullable(),
            value: z.number(),
            unit: short.default(""),
            higherIsBetter: z.boolean().default(true),
            evidenceId: short,
          }),
        )
        .max(5)
        .default([]),
      setup: z
        .object({ datasets: list, models: list, comparedWith: list })
        .default({ datasets: [], models: [], comparedWith: [] }),
      limitations: list,
      limitationSource: z.enum(["review", "author"]).nullable().default(null),
      evidenceIds: ids,
    }),
  ),
});
const cut = (s: string, n: number) =>
  s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
const words = (s: string, n: number) => {
  const w = s.split(/\s+/).filter(Boolean);
  return w.length > n ? w.slice(0, n).join(" ") + "…" : s;
};
/** A number counts only if the cited evidence text literally contains it. */
export function numberInText(n: number, text: string) {
  const plain = text.replace(/(\d),(?=\d{3})/g, "$1");
  const forms = new Set([String(n), n.toFixed(1), n.toFixed(2)]);
  if (Number.isInteger(n)) forms.add(n + ".0");
  return [...forms].some((f) =>
    new RegExp("(?<![\\d.])" + f.replace(".", "\\.") + "(?![\\d])").test(plain),
  );
}
export function evidenceFor(
  data: NonNullable<Awaited<ReturnType<typeof research>>>,
  lecture: { page: number; text: string }[] = [],
) {
  const rows: Evidence[] = [];
  function add(row: Omit<Evidence, "id">) {
    if (row.text?.trim()) rows.push({ ...row, id: "E" + (rows.length + 1) });
  }
  for (const r of lecture)
    add({ ...r, type: "lecture", url: "", text: r.text.slice(0, 1500) });
  for (const { paperId } of data.timeline) {
    const p = [data.seed, ...data.followups.map((c) => c.paper)].find(
      (p) => p.id === paperId,
    )!;
    add({ paperId, type: "paper", text: p.abstract, url: p.url });
    if (p.tldr)
      add({ paperId, type: "paper", text: "TLDR: " + p.tldr, url: p.url });
    for (const text of p.passages || [])
      add({ paperId, type: "paper", text, url: p.url });
    for (const text of data.relations.find((r) => r.paperId === paperId)
      ?.evidence || [])
      add({ paperId, type: "citation", text, url: p.url });
    for (const r of data.reviews[paperId] || [])
      add({ paperId, type: "review", text: r.weaknesses, url: r.url });
    for (const a of data.adoption[paperId] || [])
      add({
        paperId,
        type: "adoption",
        text: a.name + " · " + a.source,
        url: a.url,
      });
    for (const e of explainers as {
      paperTitle: string;
      text: string;
      url: string;
    }[])
      if (e.paperTitle === p.title)
        add({ type: "explainer", paperId, url: e.url, text: e.text });
  }
  if (data.survey)
    add({
      type: "explainer",
      text: data.survey.abstract,
      url: data.survey.url,
    });
  return rows;
}
export async function writeCard(
  concept: string,
  timeline: TimelineNode[],
  evidences: Evidence[],
  purpose: Purpose = "flow",
): Promise<Card | null> {
  if (!evidences.length) return null;
  const prompt =
    "AI 학부생에게 제공된 evidences만 근거로 한국어 학습 카드를 작성한다. 영어 고유명사(방법·모델·데이터셋 이름)는 그대로 둔다. 비유 금지, 문장은 짧게 끊는다. purpose가 latest면 최근 변화 중심. " +
    "layer1.text: 강의 개념이 지금 어떻게 바뀌었는지 한 문장(40자 이내). " +
    "layer2: problem·solution 각 2문장 이내, terms 최대 3개(설명 한 문장, 강의 근거에 나온 용어면 lecturePage), O/X quiz와 해설 한 문장. 근거가 없으면 layer2는 null. " +
    "layer4: timeline의 각 논문마다 하나씩. tldrEn은 논문 핵심을 영어 한 문장(25단어 이내, 초록 표현을 살림). oneLineKo는 원조 대비 바뀐 점 한국어 한 문장(40자 이내, 원조 논문이면 이 논문이 제안한 것). " +
    "flow는 연구 흐름 {background: 연구 배경·풀려는 문제 1~2문장, steps: 방법·실험 과정 2~4단계(각 25자 이내), conclusion: 결과·결론 1~2문장}. " +
    "beforeAfter는 {before: 기존 방식, after: 이 논문 방식, changedPart: 바뀐 핵심 요소 2~4단어} 각 30자 이내, 원조 논문은 before에 그 이전 방식. " +
    "keyNumbers는 최대 3개 {metric, baseline, value, unit, higherIsBetter, evidenceId}: evidences 원문에 실제로 적힌 숫자만 쓰고 계산하거나 추정하지 마라. 숫자가 없으면 빈 배열. " +
    "setup은 {datasets, models, comparedWith} 각 최대 3개, 원문에 나온 이름만. limitations는 최대 3개, 각 20자 이내. limitationSource는 리뷰 근거면 review, 저자 진술이면 author, 없으면 null. " +
    "각 항목에 사용한 evidenceIds를 명시한다. 출력 스키마 " +
    JSON.stringify(z.toJSONSchema(output, { io: "input" }));
  const card = await callJSON(
    prompt,
    JSON.stringify({ concept, purpose, timeline, evidences }),
    output,
  );
  if (!card) return null;
  const byId = new Map(evidences.map((e) => [e.id, e]));
  const valid = (ids: string[], paperId?: string) =>
    ids.filter((id) => {
      const e = byId.get(id);
      return e && (!paperId || e.paperId === paperId);
    });
  // The headline needs evidence; when the model cites none, ground it on the papers it summarises.
  const fallback = card.layer4.flatMap((r) => valid(r.evidenceIds, r.paperId));
  const layer1Ids = valid(card.layer1.evidenceIds);
  const layer1 = {
    text: cut(card.layer1.text, 60),
    evidenceIds: layer1Ids.length ? layer1Ids : fallback.slice(0, 2),
  };
  if (!layer1.evidenceIds.length) return null;
  let layer2: Card["layer2"] = null;
  if (card.layer2) {
    const evidenceIds = valid(card.layer2.evidenceIds);
    if (evidenceIds.length)
      layer2 = {
        ...card.layer2,
        evidenceIds,
        terms: card.layer2.terms
          .slice(0, 3)
          .map(({ lecturePage, ...t }) =>
            lecturePage &&
            evidences.some(
              (e) => e.type === "lecture" && e.page === lecturePage,
            )
              ? { ...t, lecturePage }
              : t,
          ),
      };
  }
  const allText = evidences
    .map((e) => e.text)
    .join("\n")
    .toLowerCase();
  const named = (xs: string[]) =>
    xs.filter((x) => x && allText.includes(x.toLowerCase())).slice(0, 3);
  const layer4: PaperDigest[] = [];
  for (const n of timeline) {
    const row = card.layer4.find((r) => r.paperId === n.paperId);
    if (!row) continue; // shown as "정리 정보 없음"
    const evidenceIds = valid(row.evidenceIds, n.paperId);
    if (!evidenceIds.length) continue;
    const reviewed = evidences.some(
      (e) => e.type === "review" && e.paperId === n.paperId,
    );
    layer4.push({
      paperId: n.paperId,
      role: n.role,
      evidenceIds,
      tldrEn: words(row.tldrEn, 25),
      oneLineKo: cut(row.oneLineKo, 50),
      ...(row.flow?.background && row.flow.conclusion
        ? {
            flow: {
              background: cut(row.flow.background, 160),
              steps: row.flow.steps
                .filter(Boolean)
                .slice(0, 4)
                .map((x) => cut(x, 40)),
              conclusion: cut(row.flow.conclusion, 160),
            },
          }
        : {}),
      ...(row.beforeAfter?.before && row.beforeAfter.after
        ? {
            beforeAfter: {
              before: cut(row.beforeAfter.before, 40),
              after: cut(row.beforeAfter.after, 40),
              changedPart: cut(row.beforeAfter.changedPart, 24),
            },
          }
        : {}),
      keyNumbers: row.keyNumbers
        .filter((k) => {
          const e = byId.get(k.evidenceId);
          return (
            e &&
            e.paperId === n.paperId &&
            numberInText(k.value, e.text) &&
            (k.baseline === null || numberInText(k.baseline, e.text))
          );
        })
        .slice(0, 3),
      setup: {
        datasets: named(row.setup.datasets),
        models: named(row.setup.models),
        comparedWith: named(row.setup.comparedWith),
      },
      limitations: row.limitations.slice(0, 3).map((l) => cut(l, 30)),
      // A "reviewer" label needs a review in the evidence.
      limitationSource:
        row.limitationSource === "review" && !reviewed
          ? row.limitations.length
            ? "author"
            : null
          : row.limitationSource,
    });
  }
  return { layer1, layer2, layer4, concept, purpose, timeline, evidences };
}
