"use client";
import { useState } from "react";
import type { Discovery, Paper, RelatedPaper, ScopeKind } from "@/types";
import ReasonDrawer, { type Reason } from "./ReasonDrawer";
export function PaperLinks({ paper }: { paper: Paper }) {
  return (
    <div className="mt-2 flex flex-wrap gap-4 text-sm text-accent">
      {/^https:\/\//.test(paper.url) && (
        <a target="_blank" rel="noreferrer" href={paper.url}>
          논문 원문 ↗
        </a>
      )}
      {paper.source === "arxiv" && (
        <a
          target="_blank"
          rel="noreferrer"
          href={"https://www.alphaxiv.org/abs/" + encodeURIComponent(paper.id)}
        >
          alphaXiv ↗
        </a>
      )}
      {paper.doi && (
        <a
          target="_blank"
          rel="noreferrer"
          href={"https://doi.org/" + encodeURI(paper.doi)}
        >
          DOI ↗
        </a>
      )}
    </div>
  );
}
const whyLabel = {
  keyword: "키워드 일치",
  similar: "S2 유사 논문",
  cites: "출발 논문을 인용",
  "llm-unverified": "LLM 후보 · 인용 미확인",
};
const sourceLabel = (p: Paper) =>
  p.source === "s2" ? "Semantic Scholar" : "arXiv";
function Result({
  paper,
  label,
  warning,
  onWhy,
}: {
  paper: RelatedPaper;
  label: string;
  warning?: string;
  onWhy?: (r: Reason) => void;
}) {
  const [full, expand] = useState(false);
  return (
    <article className="border-t py-4">
      <p className="sub flex flex-wrap items-center gap-2 text-xs">
        <span>
          {label} · {paper.year} · {sourceLabel(paper)}
        </span>
        {paper.why && (
          <span
            className={
              "rounded-full border px-2 py-0.5 " +
              (paper.why === "cites" ? "border-standard/50 text-standard" : "")
            }
          >
            {whyLabel[paper.why]}
          </span>
        )}
      </p>
      <strong className="mt-1 block font-mono text-sm">{paper.title}</strong>
      {paper.ko && <p className="mt-1 text-sm">{paper.ko}</p>}
      {(paper.buildsOn || paper.advance || paper.trend) && (
        <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 text-sm">
          {(
            [
              ["이어받은 연구", paper.buildsOn],
              ["발전 사항", paper.advance],
              ["연구 동향", paper.trend],
            ] as const
          )
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="sub text-xs font-semibold leading-5">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
      )}
      {(paper.whyRead || !!paper.reasons?.length) && (
        <button
          type="button"
          onClick={() =>
            onWhy?.({
              title: paper.title,
              year: paper.year,
              reasons: [
                ...(paper.whyRead ? [paper.whyRead] : []),
                ...(paper.reasons || []),
              ],
              ...(paper.jev ? { jev: paper.jev } : {}),
              ...(paper.scope
                ? {
                    scope: {
                      kind:
                        (Object.entries(paper.scope.scope).sort(
                          (a, b) => b[1] - a[1],
                        )[0]?.[0] as ScopeKind) || "core",
                      domain: paper.scope.domain,
                      source: paper.scope.source,
                    },
                  }
                : {}),
            })
          }
          className="mt-2 block w-full rounded-panel bg-accent/5 px-3 py-2 text-left text-sm hover:bg-accent/10"
        >
          <span className="flex items-center justify-between text-xs font-semibold text-accent">
            함께 읽으면 좋은 이유
            <span className="font-normal">추천 확률 보기 →</span>
          </span>
          {paper.whyRead && <p className="mt-0.5">{paper.whyRead}</p>}
          {!!paper.reasons?.length && (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {paper.reasons.map((r) => (
                <span
                  key={r}
                  className="rounded-full border border-accent/30 bg-paper px-2 py-0.5 text-[11px]"
                >
                  {r}
                </span>
              ))}
            </span>
          )}
        </button>
      )}
      {warning && <p className="mt-1 text-xs text-frontier">{warning}</p>}
      <div className="flex flex-wrap items-center gap-4">
        {paper.abstract && (
          <button
            className="mt-2 text-sm text-accent"
            aria-expanded={full}
            onClick={() => expand(!full)}
          >
            {full ? "초록 닫기" : "원문 초록 보기"}
          </button>
        )}
        <PaperLinks paper={paper} />
      </div>
      {full && (
        <p className="sub mt-3 text-sm leading-relaxed">{paper.abstract}</p>
      )}
    </article>
  );
}
const intro: Record<string, string> = {
  arxiv: "Semantic Scholar에 연결하지 못해 arXiv에서 찾은 결과예요.",
  open: "Semantic Scholar에 연결하지 못해 arXiv에서 찾은 결과예요.",
  s2: "타임라인은 원조부터 최근까지 흐름을 대표하는 논문만 골랐어요. 아래는 같은 흐름에서 갈라져 나온 연구로, 어떤 논문을 이어받아 무엇을 발전시켰는지와 어떤 연구 동향에서 나왔는지 함께 보여 줘요.",
};
export default function Related({
  data,
  partial = false,
}: {
  data: Discovery;
  partial?: boolean;
}) {
  const [why, explain] = useState<Reason | null>(null);
  if (!partial && !data.related.length) return null;
  // A short list: the card picks at most four, each with its reasons.
  const rows = data.related.slice(0, 6);
  return (
    <section className="panel mt-6">
      <h2 className="mb-2 text-lg font-bold">
        {partial ? "검색된 연구 자료" : "함께 읽을 연구"}
      </h2>
      <p className="sub mb-5">{intro[data.provider] || intro.arxiv}</p>
      {partial && (
        <Result
          paper={data.seed}
          label="출발 논문 후보"
          warning={
            data.seedSource === "fallback"
              ? "자동으로 고른 출발 논문 · 정확하지 않을 수 있어요"
              : undefined
          }
        />
      )}
      {rows.map((p) => (
        <Result key={p.id} paper={p} label="관련 연구" onWhy={explain} />
      ))}
      <ReasonDrawer item={why} close={() => explain(null)} />
    </section>
  );
}
