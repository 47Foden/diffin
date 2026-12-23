import { z } from "zod";
import type { Card, Evidence, TimelineNode, Purpose } from "@/types";
import { callJSON } from "../llm";
import type { research } from "../pipeline";
import explainers from "@/data/explainers.json";
const text = z.string().trim().min(1),
  ids = z.array(text);
const output = z.object({
  layer1: z.object({ text: text.max(40), evidenceIds: ids }),
  layer2: z.object({
    problem: text,
    solution: text,
    terms: z
      .array(
        z.object({
          term: text,
          desc: text,
          lecturePage: z.number().int().optional(),
        }),
      )
      .max(3),
    quiz: z.object({ question: text, answer: z.boolean(), explain: text }),
    evidenceIds: ids,
  }),
  layer4: z.array(
    z.object({
      paperId: text,
      role: z.enum(["원조", "전환점", "표준", "최전선"]),
      summary: z.object({
        background: text,
        setup: text,
        baseline: text,
        results: text,
        limitations: text,
      }),
      limitationSource: z.enum(["review", "author"]).nullable(),
      evidenceIds: ids,
    }),
  ),
});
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
    "AI 학부생에게 제공된 evidences만 근거로 한국어 학습 카드를 작성한다. 영어 고유명사는 유지하고 비유 금지. purpose latest면 최근 변화 중심. layer1.text는 강의 개념의 변화 한 문장 40자 이내. problem, solution은 각각 2문장 이내. terms는 최대 3개, 설명 한 문장, 강의에서 나온 경우에만 lecturePage 포함. O/X 퀴즈와 해설 한 문장. layer4는 timeline 각 논문의 연구 배경·실험 조건·비교 대상·정량 근거·한계를 각각 1~2문장, 자료가 없으면 정보 없음. 한계는 리뷰 우선(review), 저자 진술(author), 없으면 null. 각 섹션에 사용한 evidenceIds를 명시한다. 출력 스키마 " +
    JSON.stringify(z.toJSONSchema(output));
  const card = await callJSON(
    prompt,
    JSON.stringify({ concept, purpose, timeline, evidences }),
    output,
  );
  if (!card) return null;
  for (const row of [card.layer1, card.layer2, ...card.layer4]) {
    row.evidenceIds = row.evidenceIds.filter((id) =>
      evidences.some(
        (e) =>
          e.id === id && (!("paperId" in row) || row.paperId === e.paperId),
      ),
    );
    if (!row.evidenceIds.length) return null;
  }
  for (const term of card.layer2.terms)
    if (
      !evidences.some(
        (e) => e.type === "lecture" && e.page === term.lecturePage,
      )
    )
      delete term.lecturePage;
  if (
    card.layer4.length !== timeline.length ||
    timeline.some(
      (n) =>
        !card.layer4.some((r) => r.paperId === n.paperId && r.role === n.role),
    )
  )
    return null;
  for (const row of card.layer4)
    if (
      row.limitationSource === "review" &&
      !evidences.some(
        (e) => e.type === "review" && row.evidenceIds.includes(e.id),
      )
    )
      return null;
  return { ...card, concept, purpose, timeline, evidences };
}
