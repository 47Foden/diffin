import { z } from "zod";
import { callJSON } from "../llm";
import { get, set, hash } from "../cache";
import type { Paper, Citation, Relation } from "@/types";
const schema = z.object({
  items: z
    .array(
      z.object({
        paperId: z.string(),
        relation: z.enum(["확장", "대체", "비교", "단순 언급"]),
        changed: z.string(),
        reason: z.string(),
        evidence: z.array(z.string()),
        evidenceSource: z.enum(["citation", "passage", "abstract"]).optional(),
        confidence: z.enum(["high", "medium", "low"]).optional(),
      }),
    )
    .max(5),
});
const describe = ({ title, abstract, id }: Paper) => ({ title, abstract, id });
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const rank = { high: 2, medium: 1, low: 0 } as const;
type Confidence = keyof typeof rank;

/** Where the quoted sentence actually is. The model's own label is not trusted. */
function locate(
  sentence: string,
  p: { contexts: string[]; passages: string[]; abstract: string },
): Relation["evidenceSource"] | null {
  const s = squash(sentence);
  if (!s) return null;
  if (p.contexts.some((c) => squash(c).includes(s))) return "citation";
  if (p.passages.some((c) => squash(c).includes(s))) return "passage";
  if (squash(p.abstract).includes(s)) return "abstract";
  return null;
}

const prompt =
  "두 논문의 관계를 판단한다. 근거 우선순위는 인용 문장(contexts) > 본문 발췌(passages) > 초록(abstract)이다. " +
  "relation 정의: 대체(원 논문 방법을 다른 방법으로 바꾸거나 한계를 해결), 확장(방법을 유지하며 대상·조건을 넓힘), 비교(baseline으로만 사용), 단순 언급(배경 인용). " +
  "초록이나 본문에서 원 논문 또는 원 논문의 방법 이름을 직접 언급하며 바꾼 점을 설명하면 대체·확장으로 판단해도 된다. " +
  "hypothesis는 참고만 하고, 근거 문장에서 확인되지 않으면 따르지 마라. " +
  "evidence에는 근거로 쓴 문장을 입력에서 한 글자도 바꾸지 말고 그대로 복사한다. " +
  "confidence: 인용 문장 근거 high, 본문·초록에서 원 논문 또는 그 방법을 직접 언급 medium, 방법 이름만 간접적으로 일치 low. " +
  "changed는 대체·확장일 때만 원 논문 대비 변화 한 문장(한국어 40자 이내), 나머지는 빈 문자열. reason은 원 논문의 어떤 한계 때문인지 한 문장, 근거가 없으면 빈 문자열. " +
  "각 논문마다 {items:[{paperId,relation,changed,reason,evidence,evidenceSource,confidence}]} 형식.";

export async function classifyRelations(seed: Paper, citations: Citation[]) {
  const list = citations.slice(0, 20).map((c) => ({
    ...describe(c.paper),
    contexts: c.contexts.slice(0, 3),
    passages: (c.paper.passages || []).slice(0, 4),
    ...(c.hypothesis ? { hypothesis: c.hypothesis } : {}),
    cites: c.cites !== false,
  }));
  const key = (p: (typeof list)[number]) =>
    "relation-v4-" + hash(JSON.stringify([describe(seed), p]));
  const rows = new Map<string, Relation>();
  await Promise.all(
    list.map(async (p) => {
      const hit = await get<Relation>(key(p));
      if (hit) rows.set(p.id, hit);
    }),
  );
  const pending = list.filter((p) => !rows.has(p.id));
  for (let i = 0; i < pending.length; i += 5) {
    const batch = pending.slice(i, i + 5);
    // Short aliases (P1…): models do not copy 40-character S2 IDs reliably.
    const result = await callJSON(
      prompt,
      JSON.stringify({
        seed: { ...describe(seed), id: "P0" },
        batch: batch.map(({ cites, ...p }, k) => ({ ...p, id: "P" + (k + 1) })),
      }),
      schema,
    );
    await Promise.all(
      batch.map(async (p, k) => {
        const r =
          result?.items.find((x) => x.paperId === "P" + (k + 1)) ||
          result?.items.find((x) => x.paperId === p.id) ||
          (result?.items.length === batch.length ? result.items[k] : undefined);
        const found = (r?.evidence || [])
          .map((s) => ({ s, at: locate(s, p) }))
          .filter((x) => x.at);
        const evidence = found.map((x) => x.s);
        const evidenceSource = found.some((x) => x.at === "citation")
          ? "citation"
          : found.some((x) => x.at === "passage")
            ? "passage"
            : found.length
              ? "abstract"
              : undefined;
        const relation = r && evidence.length ? r.relation : "단순 언급";
        const changed = relation === "대체" || relation === "확장";
        // A citation sentence is the strongest evidence; a paper not confirmed to cite the seed is at most low.
        let confidence: Confidence =
          evidenceSource === "citation"
            ? "high"
            : r?.confidence === "low"
              ? "low"
              : "medium";
        if (!p.cites) confidence = "low";
        const row: Relation = {
          paperId: p.id,
          relation,
          evidence,
          changed: changed ? r!.changed.slice(0, 60) : "",
          reason: changed ? r!.reason : "",
          ...(evidenceSource ? { evidenceSource, confidence } : {}),
        };
        rows.set(p.id, row);
        if (r) await set(key(p), row);
      }),
    );
  }
  return list.map((p) => rows.get(p.id)!);
}
