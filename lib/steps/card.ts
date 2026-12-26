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
/**
 * Length guard for model text. Text is never cut mid-sentence with "…": an overlong answer
 * is shortened to its sentences that fit, and kept whole when even the first one is longer.
 */
const cut = (s: string, n: number) => {
  if (s.length <= n) return s;
  const parts = s.split(/(?<=[.!?다요음함])\s+/);
  let out = "";
  for (const p of parts) {
    if ((out + " " + p).trim().length > n) break;
    out = (out + " " + p).trim();
  }
  return out || s;
};
const words = (s: string, n: number) => {
  const w = s.split(/\s+/).filter(Boolean);
  return w.length > n ? cut(s, n * 8) : s;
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
// Lenient parsing: a field the model gets wrong falls back instead of failing the card.
const str = z.string().trim().catch("");
const strs = z
  .array(z.unknown())
  .transform((xs) =>
    xs
      .filter((x): x is string => typeof x === "string" && !!x.trim())
      .map((x) => x.trim()),
  )
  .catch([]);
const num = z.preprocess(
  (v) => (typeof v === "string" ? parseFloat(v.replace(/,/g, "")) : v),
  z.number().finite(),
);
const keyNumber = z.object({
  metric: z.string().trim().min(1),
  baseline: num.nullable().catch(null),
  value: num,
  unit: str,
  higherIsBetter: z.boolean().catch(true),
  evidenceId: str,
});
const digestSchema = z.object({
  tldrEn: str,
  oneLineKo: str,
  principle: str,
  advances: strs,
  flow: z
    .object({ background: str, steps: strs, conclusion: str })
    .nullable()
    .catch(null),
  beforeAfter: z
    .object({ before: str, after: str, changedPart: str })
    .nullable()
    .catch(null),
  keyNumbers: z
    .array(z.unknown())
    .transform((xs) =>
      xs.flatMap((x) => {
        const r = keyNumber.safeParse(x);
        return r.success ? [r.data] : [];
      }),
    )
    .catch([]),
  setup: z
    .object({ datasets: strs, models: strs, comparedWith: strs })
    .catch({ datasets: [], models: [], comparedWith: [] }),
  limitations: strs,
  limitationSource: z.enum(["review", "author"]).nullable().catch(null),
  evidenceIds: strs,
});
const headSchema = z.object({
  layer1: z.object({ text: str, evidenceIds: strs }),
  layer2: z
    .object({
      problem: z.string().trim().min(1),
      solution: z.string().trim().min(1),
      terms: z
        .array(
          z.object({
            term: str,
            desc: str,
            lecturePage: z.number().int().nullable().catch(null),
          }),
        )
        .catch([]),
      quiz: z.object({
        question: str,
        answer: z.boolean().catch(true),
        explain: str,
      }),
      evidenceIds: strs,
    })
    .nullable()
    .catch(null),
});

const sentences = (t: string) =>
  t
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Without a model summary, the paper's own sentences still fill the research-flow diagram. */
function autoDigest(n: TimelineNode, own: Evidence[]): PaperDigest | null {
  const abstract = own.find(
    (e) => e.type === "paper" && !e.text.startsWith("TLDR: "),
  );
  const tldr = own.find((e) => e.text.startsWith("TLDR: "))?.text.slice(6);
  const s = sentences(abstract?.text || "");
  if (!s.length && !tldr) return null;
  return {
    paperId: n.paperId,
    role: n.role,
    evidenceIds: own.slice(0, 2).map((e) => e.id),
    limitationSource: null,
    auto: true,
    tldrEn: tldr || s[0],
    oneLineKo: n.changed && !n.changed.startsWith("출발점") ? n.changed : "",
    ...(s.length >= 2
      ? {
          flow: {
            // Whole sentences: the reader never meets a sentence cut off with "…".
            background: s[0],
            steps: s.slice(1, -1).slice(0, 3),
            conclusion: s[s.length - 1],
          },
        }
      : {}),
    keyNumbers: [],
    setup: { datasets: [], models: [], comparedWith: [] },
    limitations: [],
  };
}

async function digest(
  concept: string,
  n: TimelineNode,
  origin: TimelineNode,
  own: Evidence[],
  reviewed: boolean,
  prev?: TimelineNode,
): Promise<PaperDigest | null> {
  if (!own.length) return null;
  const out = await callJSON(
    "AI 학부생을 위해 논문 한 편을 정리한다. 제공된 evidences만 근거로 쓰고 지어내지 마라. 한국어로 쓰고 영어 고유명사(방법·모델·데이터셋 이름)는 그대로 둔다. 비유 금지, 문장은 짧게. " +
      "tldrEn: 논문 핵심을 영어 한 문장(25단어 이내). oneLineKo: 원조 논문 대비 바뀐 점 한 문장(40자 이내, 원조 논문이면 이 논문이 제안한 것). " +
      "principle: 이 논문의 핵심 개념·작동 원리 한 문장(50자 이내, 예: '이미지를 16×16 패치로 잘라 토큰처럼 self-attention에 넣는다'). " +
      "advances: 앞 단계 논문(previous, 없으면 origin) 대비 주요 변경·발전 사항 1~3개(각 35자 이내, 무엇을 바꿔 무엇이 나아졌는지). " +
      "flow: {background: 연구 배경·풀려는 문제 1~2문장, steps: 방법·실험 과정 2~4단계(각 40자 이내의 완결된 한국어 문장), conclusion: 결과·결론 1~2문장} — 모두 한국어로 쓰고 영어 원문 문장을 옮겨 적지 마라. " +
      "beforeAfter: {before: 기존 방식, after: 이 논문 방식, changedPart: 바뀐 핵심 요소 2~4단어} 각 30자 이내. " +
      "keyNumbers: 최대 3개 {metric, baseline(number|null), value(number), unit, higherIsBetter, evidenceId} — evidences 원문에 적힌 숫자만, 없으면 []. " +
      "setup: {datasets, models, comparedWith} 각 최대 3개, 원문에 나온 이름만. limitations: 최대 3개, 각 20자 이내. limitationSource: 리뷰 근거면 review, 저자 진술이면 author, 없으면 null. " +
      "evidenceIds: 사용한 evidence id 목록. JSON 객체 하나로 답한다.",
    JSON.stringify({
      concept,
      role: n.role,
      paper: { title: n.title, year: n.year },
      origin: { title: origin.title, year: origin.year },
      ...(prev && prev.paperId !== n.paperId
        ? { previous: { title: prev.title, year: prev.year } }
        : {}),
      changedFromOrigin: n.changed,
      evidences: own.map(({ id, type, text }) => ({
        id,
        type,
        text: text.slice(0, 2500),
      })),
    }),
    digestSchema,
  );
  if (!out) return null;
  const byId = new Map(own.map((e) => [e.id, e]));
  const evidenceIds = out.evidenceIds.filter((id) => byId.has(id));
  const text = own
    .map((e) => e.text)
    .join("\n")
    .toLowerCase();
  const named = (xs: string[]) =>
    xs.filter((x) => text.includes(x.toLowerCase())).slice(0, 3);
  return {
    paperId: n.paperId,
    role: n.role,
    evidenceIds: evidenceIds.length
      ? evidenceIds
      : own.slice(0, 1).map((e) => e.id),
    tldrEn: words(out.tldrEn, 35),
    oneLineKo: cut(out.oneLineKo, 80),
    ...(out.principle ? { principle: cut(out.principle, 120) } : {}),
    ...(out.advances.length
      ? { advances: out.advances.slice(0, 3).map((a) => cut(a, 90)) }
      : {}),
    ...(out.flow?.background && out.flow.conclusion
      ? {
          flow: {
            background: cut(out.flow.background, 300),
            steps: out.flow.steps.slice(0, 4).map((x) => cut(x, 120)),
            conclusion: cut(out.flow.conclusion, 300),
          },
        }
      : {}),
    ...(out.beforeAfter?.before && out.beforeAfter.after
      ? {
          beforeAfter: {
            before: cut(out.beforeAfter.before, 90),
            after: cut(out.beforeAfter.after, 90),
            changedPart: cut(out.beforeAfter.changedPart, 40),
          },
        }
      : {}),
    keyNumbers: out.keyNumbers
      .filter((k) => {
        const e = byId.get(k.evidenceId);
        return (
          e &&
          numberInText(k.value, e.text) &&
          (k.baseline === null || numberInText(k.baseline, e.text))
        );
      })
      .slice(0, 3),
    setup: {
      datasets: named(out.setup.datasets),
      models: named(out.setup.models),
      comparedWith: named(out.setup.comparedWith),
    },
    limitations: out.limitations.slice(0, 3).map((l) => cut(l, 80)),
    // A "reviewer" label needs a review in the evidence.
    limitationSource:
      out.limitationSource === "review" && !reviewed
        ? out.limitations.length
          ? "author"
          : null
        : out.limitationSource,
  };
}

/**
 * One small call for the headline and one per paper (in parallel). A failed paper summary
 * falls back to the paper's own sentences, so the card never disappears for lack of a summary.
 */
export async function writeCard(
  concept: string,
  timeline: TimelineNode[],
  evidences: Evidence[],
  purpose: Purpose = "flow",
): Promise<Card | null> {
  if (!evidences.length || !timeline.length) return null;
  const origin = timeline[0];
  const ownOf = (id: string) => evidences.filter((e) => e.paperId === id);
  const [head, ...digests] = await Promise.all([
    callJSON(
      "AI 학부생에게 제공된 evidences만 근거로 한국어 학습 카드의 머리말을 쓴다. 영어 고유명사는 그대로 둔다. 비유 금지. purpose가 latest면 최근 변화 중심. " +
        "layer1: {text: 강의 개념이 지금 어떻게 바뀌었는지 한 문장(40자 이내), evidenceIds}. " +
        "layer2: {problem, solution 각 2문장 이내, terms: 최대 3개 {term, desc, lecturePage}, quiz: {question, answer(boolean), explain}, evidenceIds} 또는 근거가 없으면 null. JSON 객체 하나로 답한다.",
      JSON.stringify({
        concept,
        purpose,
        timeline: timeline.map(({ role, year, title, changed }) => ({
          role,
          year,
          title,
          changed,
        })),
        evidences: evidences.map(({ id, type, text, page }) => ({
          id,
          type,
          page,
          text: text.slice(0, 800),
        })),
      }),
      headSchema,
    ),
    ...timeline.map((n, i) =>
      digest(
        concept,
        n,
        origin,
        ownOf(n.paperId),
        evidences.some((e) => e.type === "review" && e.paperId === n.paperId),
        timeline[i - 1],
      ).then((d) => d || autoDigest(n, ownOf(n.paperId))),
    ),
  ]);
  const valid = (ids: string[]) =>
    ids.filter((id) => evidences.some((e) => e.id === id));
  const layer4 = digests.filter((d): d is PaperDigest => !!d);
  const fallbackIds = ownOf(origin.paperId)
    .slice(0, 1)
    .map((e) => e.id);
  const headIds = valid(head?.layer1.evidenceIds || []);
  const last = timeline[timeline.length - 1];
  const layer1 =
    head?.layer1.text && (headIds.length || fallbackIds.length)
      ? {
          text: cut(head.layer1.text, 90),
          evidenceIds: headIds.length ? headIds : fallbackIds,
        }
      : {
          text: cut(
            timeline.length > 1
              ? origin.year +
                  "년 출발점에서 " +
                  last.year +
                  "년까지 " +
                  timeline.length +
                  "단계 흐름"
              : concept + "의 출발점",
            60,
          ),
          evidenceIds: fallbackIds.length ? fallbackIds : [evidences[0].id],
        };
  let layer2: Card["layer2"] = null;
  if (head?.layer2) {
    const evidenceIds = valid(head.layer2.evidenceIds);
    if (evidenceIds.length)
      layer2 = {
        ...head.layer2,
        evidenceIds,
        terms: head.layer2.terms
          .filter((t) => t.term && t.desc)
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
  return { layer1, layer2, layer4, concept, purpose, timeline, evidences };
}
