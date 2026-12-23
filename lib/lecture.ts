import { z } from "zod";
import { get, set, hash } from "./cache";
import { callJSON } from "./llm";
import type { Concept } from "@/types";
type Page = { page: number; text: string };
export type Lecture = { lectureId: string; pages: Page[]; concepts: Concept[] };
const term = z.string().trim().min(1).max(180);
const schema = z.object({
  items: z
    .array(
      z.object({
        page: z.number().int(),
        concept: term,
        englishTerm: term,
        summary: z.string().min(1),
      }),
    )
    .max(30),
});
export async function extract(pages: Page[]) {
  const concepts = new Map<string, Concept>();
  for (let i = 0; i < pages.length; i += 10) {
    const batch = pages.slice(i, i + 10);
    const out = await callJSON(
      "강의 페이지마다 후속 연구할 기술 개념(방법, 구조, 알고리즘)만 최대 3개 추출하라. 정의, 예시, 정리 같은 일반 단어 제외. 페이지 안 정보로만 영어 표준 명칭과 한 줄 한국어 요약을 작성하라. {items:[{page:number,concept:string,englishTerm:string,summary:string}]}",
      JSON.stringify(batch),
      schema,
    );
    if (!out) throw Error("LLM");
    for (const { page } of batch) {
      const seen = new Set<string>();
      for (const item of out.items.filter((x) => x.page === page)) {
        const key = item.englishTerm.toLowerCase();
        if (
          seen.size >= 3 ||
          seen.has(key) ||
          /^(정의|예시|정리)$/.test(item.concept)
        )
          continue;
        seen.add(key);
        const prior = concepts.get(key);
        if (prior) prior.pages.push(page);
        else
          concepts.set(key, {
            concept: item.concept,
            englishTerm: item.englishTerm,
            summary: item.summary,
            pages: [page],
          });
      }
    }
  }
  return [...concepts.values()];
}
export async function parseLecture(bytes: Uint8Array) {
  const lectureId = hash(bytes),
    key = "lecture-" + lectureId;
  const hit = await get<Lecture>(key);
  if (hit) return hit;
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdf.getDocument({
    data: bytes,
    isEvalSupported: false,
    useSystemFonts: true,
  });
  const pages: Page[] = [];
  try {
    const doc = await task.promise;
    for (let page = 1; page <= doc.numPages; page++) {
      const slide = await doc.getPage(page);
      const content = await slide.getTextContent();
      const text = content.items
        .map((x) => ("str" in x ? x.str : ""))
        .join(" ")
        .trim();
      if (text.length >= 50) pages.push({ page, text });
      slide.cleanup();
    }
  } finally {
    await task.destroy();
  }
  if (!pages.length) throw Error("empty");
  const result = { lectureId, pages, concepts: await extract(pages) };
  await set(key, result);
  return result;
}
export async function lecturePages(id: string, term: string) {
  const l = await get<Lecture>("lecture-" + id);
  const c = l?.concepts.find(
    (c) => c.englishTerm.toLowerCase() === term.toLowerCase(),
  );
  if (!l || !c) throw Error("lecture");
  return l.pages
    .filter((p) => c.pages.includes(p.page))
    .map((p) => ({ ...p, text: p.text.slice(0, 1500) }));
}
