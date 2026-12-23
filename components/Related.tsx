"use client";
import { useState } from "react";
import type { Discovery, Paper, RelatedPaper } from "@/types";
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
      {paper.doi && paper.source !== "crossref" && (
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
  cites: "출발 논문을 인용",
  "llm-unverified": "LLM 후보 · 인용 미확인",
};
const sourceLabel = (p: Paper) =>
  p.source === "s2"
    ? "Semantic Scholar"
    : p.source === "arxiv"
      ? "arXiv"
      : p.source === "openalex"
        ? "OpenAlex"
        : "Crossref";
function Result({
  paper,
  label,
  warning,
}: {
  paper: RelatedPaper;
  label: string;
  warning?: string;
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
      <strong
        className="mt-1 block truncate font-mono text-sm"
        title={paper.title}
      >
        {paper.title}
      </strong>
      {paper.ko && <p className="mt-1 text-sm">{paper.ko}</p>}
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
  keyword: "발전 관계를 확인하지 못한 키워드 검색 결과예요.",
  open: "발전 관계를 확인하지 못한 키워드 검색 결과예요.",
  openalex: "인용 관계는 확인했지만 변화 근거가 약한 자료예요.",
  s2: "인용 관계는 확인했지만 선정 조건을 채우지 못한 자료예요.",
};
export default function Related({
  data,
  partial = false,
}: {
  data: Discovery;
  partial?: boolean;
}) {
  const [all, showAll] = useState(false);
  if (!partial && !data.related.length) return null;
  const rows = all ? data.related : data.related.slice(0, 5);
  return (
    <section className="panel mt-6">
      <h2 className="mb-2 text-lg font-bold">
        {partial ? "검색된 연구 자료" : "함께 읽을 연구"}
      </h2>
      <p className="sub mb-5">{intro[data.provider] || intro.keyword}</p>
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
        <Result key={p.id} paper={p} label="관련 연구" />
      ))}
      {data.related.length > 5 && (
        <button className="chip mt-3" onClick={() => showAll(!all)}>
          {all ? "접기" : "더 보기 (" + (data.related.length - 5) + ")"}
        </button>
      )}
    </section>
  );
}
