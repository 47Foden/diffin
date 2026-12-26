import { z } from "zod";
import { callJSONOrThrow } from "../llm";
import { sameTitle } from "../titles";
import { get, set } from "../cache";
import { paperBody } from "../paperParser";
import { papersById } from "../semanticScholar";
import { numberInText } from "./card";
import { arxivId, searchArxiv } from "../arxiv";
import type { Paper, PaperVisual } from "@/types";

/**
 * A paper's model and experiments for drawing: structure blocks, procedure steps, a setup
 * table and result charts, read from the paper body (arXiv) or, failing that, its abstract.
 * Every number in a chart must appear in the text it was read from.
 */
const str = z.string().trim().catch("");
const num = z.preprocess(
  (v) => (typeof v === "string" ? Number(v.replace(/[,%\s]/g, "")) : v),
  z.number().finite(),
);
const schema = z.object({
  architecture: z
    .object({
      input: str,
      blocks: z
        .array(z.object({ name: str, role: str }))
        .catch([])
        .transform((b) => b.filter((x) => x.name).slice(0, 7)),
      output: str,
    })
    .nullable()
    .catch(null),
  procedure: z
    .array(z.object({ step: str, detail: str }))
    .catch([])
    .transform((p) => p.filter((x) => x.step).slice(0, 6)),
  setup: z
    .object({
      datasets: z
        .array(z.object({ name: str, task: str }))
        .catch([])
        .transform((d) => d.filter((x) => x.name).slice(0, 6)),
      baselines: z.array(str).catch([]),
      metrics: z.array(str).catch([]),
      training: z.array(str).catch([]),
    })
    .nullable()
    .catch(null),
  results: z
    .array(
      z.object({
        title: str,
        metric: str,
        unit: str,
        higherIsBetter: z.boolean().catch(true),
        rows: z
          .array(
            z.object({
              method: str,
              value: num.catch(NaN),
              ours: z.boolean().catch(false),
            }),
          )
          .catch([]),
      }),
    )
    .catch([]),
  ablation: z
    .object({
      metric: str,
      unit: str,
      higherIsBetter: z.boolean().catch(true),
      rows: z
        .array(
          z.object({
            variant: str,
            value: num.catch(NaN),
            full: z.boolean().catch(false),
          }),
        )
        .catch([]),
    })
    .nullable()
    .catch(null),
  takeaways: z.array(str).catch([]),
});

const prompt =
  "너는 논문의 모델과 실험을 그림·표·그래프로 그리기 위한 데이터를 뽑는 도구다. text에 있는 내용만 쓰고 지어내지 마라. " +
  "고유명사(모델·데이터셋·지표 이름)는 원문 표기 그대로, 설명(role, detail, task, takeaways)은 한국어로 짧게 쓴다. " +
  "architecture: 제안 모델의 구조를 입력 → 구성 블록(3~7개, 처리 순서대로; name은 블록 이름, role은 그 블록이 하는 일 20자 이내) → 출력으로. 모델 구조가 없는 논문이면 null. " +
  "procedure: 실험 과정 3~6단계(step은 10자 이내 제목, detail은 40자 이내). " +
  "setup: datasets[{name, task}], baselines(비교 대상 이름), metrics(평가 지표), training(학습 설정: 하드웨어·에폭·배치 등 짧게). " +
  "results: 본문 표에서 주요 결과 최대 3개. 각 표마다 title(예: 'WMT14 영→독 번역'), metric, unit('%' 또는 ''), higherIsBetter, rows[{method, value, ours}] 3~6행, 제안 방법은 ours=true. value는 text에 그대로 있는 숫자만. " +
  "ablation: 구성 요소를 빼거나 바꾼 실험이 있으면 rows[{variant, value, full(전체 모델이면 true)}] 최대 6행, 없으면 null. " +
  "takeaways: 실험에서 알 수 있는 점 3개(각 40자 이내). 없는 항목은 빈 배열이나 null.";

/** Rows whose numbers are in the text; a chart needs at least two of them. */
function checked<T extends { value: number }>(rows: T[], text: string) {
  return rows.filter(
    (r) => Number.isFinite(r.value) && numberInText(r.value, text),
  );
}

/** What the card already knows about the paper, so the drawing does not depend on S2. */
export type PaperHint = { title?: string; abstract?: string; arxivId?: string };

/** The paper's arXiv ID: given, from S2, or found on arXiv by its exact title. */
async function findArxiv(id: string, hint: PaperHint, paper?: Paper) {
  if (arxivId.test(id)) return id;
  if (hint.arxivId && arxivId.test(hint.arxivId)) return hint.arxivId;
  if (paper?.arxivId) return paper.arxivId;
  const title = hint.title || paper?.title;
  if (!title) return undefined;
  const hits = await searchArxiv(title, 3, "title").catch(() => []);
  return hits.find((h) => sameTitle(h.title, title))?.id;
}

/**
 * Reads the paper and asks the model for its drawing. Throws the model's failure reason
 * (wrong key, model, quota) so the page can show it; null when there is nothing to read.
 */
export async function paperVisual(
  id: string,
  hint: PaperHint = {},
): Promise<PaperVisual | null> {
  const key = "visual-v2-" + id;
  const hit = await get<PaperVisual>(key, 90);
  if (hit) return hit;
  const paper: Paper | undefined =
    arxivId.test(id) || (hint.title && hint.abstract && hint.arxivId)
      ? undefined
      : (await papersById([id]).catch(() => []))[0];
  const arxiv = await findArxiv(id, hint, paper);
  const body = arxiv ? await paperBody(arxiv) : null;
  const title = hint.title || paper?.title;
  const text = body || paper?.abstract || hint.abstract || "";
  if (text.length < 200) return null;
  // Method and experiments matter most: the start (abstract, model) and up to the results.
  const input =
    text.length > 28000
      ? text.slice(0, 16000) + "\n…\n" + text.slice(text.length - 12000)
      : text;
  const out = await callJSONOrThrow(
    prompt,
    JSON.stringify({ title, text: input }),
    schema,
  );
  if (!out) return null;
  const results = out.results
    .map((r) => ({ ...r, rows: checked(r.rows, text).slice(0, 6) }))
    .filter((r) => r.rows.length >= 2 && r.metric)
    .slice(0, 3);
  const ablation = out.ablation && {
    ...out.ablation,
    rows: checked(out.ablation.rows, text).slice(0, 6),
  };
  const setup = out.setup && {
    datasets: out.setup.datasets,
    baselines: out.setup.baselines.filter(Boolean).slice(0, 6),
    metrics: out.setup.metrics.filter(Boolean).slice(0, 5),
    training: out.setup.training.filter(Boolean).slice(0, 5),
  };
  const v: PaperVisual = {
    paperId: id,
    source: body ? "fulltext" : "abstract",
    ...(out.architecture?.blocks.length
      ? { architecture: out.architecture }
      : {}),
    ...(out.procedure.length >= 2 ? { procedure: out.procedure } : {}),
    ...(setup &&
    (setup.datasets.length || setup.baselines.length || setup.metrics.length)
      ? { setup }
      : {}),
    ...(results.length ? { results } : {}),
    ...(ablation && ablation.rows.length >= 2 ? { ablation } : {}),
    ...(out.takeaways.filter(Boolean).length
      ? { takeaways: out.takeaways.filter(Boolean).slice(0, 3) }
      : {}),
  };
  await set(key, v);
  return v;
}
