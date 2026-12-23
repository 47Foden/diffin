import type { Discovery, Paper } from "@/types";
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
function Result({ paper, label }: { paper: Paper; label: string }) {
  return (
    <details className="border-t py-4">
      <summary>
        <span className="sub">
          {label} · {paper.year} ·{" "}
          {paper.source === "s2"
            ? "Semantic Scholar"
            : paper.source === "arxiv"
              ? "arXiv"
              : "Crossref"}
        </span>
        <strong className="mt-1 block font-mono text-sm">{paper.title}</strong>
      </summary>
      {paper.abstract && (
        <p className="mt-3 text-sm leading-relaxed">{paper.abstract}</p>
      )}
      <PaperLinks paper={paper} />
    </details>
  );
}
export default function Related({
  data,
  partial = false,
}: {
  data: Discovery;
  partial?: boolean;
}) {
  if (!partial && !data.related.length) return null;
  return (
    <section className="panel mt-6">
      <h2 className="mb-2 text-lg font-bold">
        {partial ? "검색된 연구 자료" : "함께 읽을 연구"}
      </h2>
      <p className="sub mb-5">
        인용 관계나 선정 조건을 충분히 확인하지 못한 자료입니다. 제목을 누르면
        초록과 원문을 볼 수 있습니다.
      </p>
      {partial && <Result paper={data.seed} label="출발 논문 후보" />}
      {data.related.map((p) => (
        <Result key={p.id} paper={p} label="관련 연구" />
      ))}
    </section>
  );
}
