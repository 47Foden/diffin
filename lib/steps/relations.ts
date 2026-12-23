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
        changed: z.string().max(40),
        reason: z.string(),
        evidence: z.array(z.string()),
      }),
    )
    .max(5),
});
const describe = ({ title, abstract, id }: Paper) => ({ title, abstract, id });
export async function classifyRelations(seed: Paper, citations: Citation[]) {
  const list = citations
    .slice(0, 20)
    .map((c) => ({ ...describe(c.paper), contexts: c.contexts.slice(0, 3) }));
  const key = (p: (typeof list)[number]) =>
    "relation-v2-" + hash(JSON.stringify([describe(seed), p]));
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
    const result = await callJSON(
      "두 논문의 관계를 초록과 인용 문장만으로 판단한다. 대체는 다른 방법으로 바꾸거나 한계를 해결, 확장은 기존 방법을 유지하며 대상·조건을 넓힘, 비교는 baseline으로만 사용, 단순 언급은 배경 인용 또는 인용 문장 없음이다. 각 논문마다 {items:[{paperId,relation,changed,reason,evidence}]} 형식. changed는 대체·확장만 변화 한 문장(한국어 40자 이내), 나머지는 빈 문자열. reason은 원 논문 한계 한 문장 또는 근거가 없으면 빈 문자열. evidence는 contexts에서 그대로 복사한 문장 배열.",
      JSON.stringify({ seed: describe(seed), batch }),
      schema,
    );
    await Promise.all(
      batch.map(async (p) => {
        const r = result?.items.find((x) => x.paperId === p.id);

        const evidence =
          r?.evidence.filter(
            (s) => s.trim() && p.contexts.some((c) => c.includes(s)),
          ) || [];
        const relation = r && evidence.length ? r.relation : "단순 언급";
        const changed = relation === "대체" || relation === "확장";
        const row: Relation = {
          paperId: p.id,
          relation,
          evidence,
          changed: changed ? r!.changed : "",
          reason: changed ? r!.reason : "",
        };
        rows.set(p.id, row);
        if (r) await set(key(p), row);
      }),
    );
  }
  return list.map((p) => rows.get(p.id)!);
}
