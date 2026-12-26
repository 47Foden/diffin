"use client";
import { useState } from "react";
import { ArrowRight, TriangleAlert } from "lucide-react";
import type { PaperDigest, Role, KeyNumber } from "@/types";
import { Cite } from "./Evidence";
const colors: Record<Role, string> = {
  원조: "bg-origin",
  전환점: "bg-turn",
  표준: "bg-standard",
  최전선: "bg-frontier",
};
const borders: Record<Role, string> = {
  원조: "border-origin",
  전환점: "border-turn",
  표준: "border-standard",
  최전선: "border-frontier",
};
const tints: Record<Role, string> = {
  원조: "bg-origin/15",
  전환점: "bg-turn/15",
  표준: "bg-standard/15",
  최전선: "bg-frontier/15",
};
export function Badge({ role }: { role: Role }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-semibold">
      <i className={"size-2 rounded-full " + colors[role]} />
      {role}
    </span>
  );
}

/** Highlights the changed words inside the "after" text, or shows them as a chip. */
function After({
  text,
  part,
  role,
}: {
  text: string;
  part: string;
  role: Role;
}) {
  const at = part ? text.toLowerCase().indexOf(part.toLowerCase()) : -1;
  if (at < 0)
    return (
      <>
        {text}
        {part && (
          <span
            className={
              "ml-2 rounded px-1.5 text-xs font-semibold " + tints[role]
            }
          >
            {part}
          </span>
        )}
      </>
    );
  return (
    <>
      {text.slice(0, at)}
      <mark className={"rounded px-1 text-ink " + tints[role]}>
        {text.slice(at, at + part.length)}
      </mark>
      {text.slice(at + part.length)}
    </>
  );
}

function BeforeAfter({ row }: { row: PaperDigest }) {
  const b = row.beforeAfter!;
  return (
    <div className="grid items-stretch gap-2 sm:grid-cols-[1fr_auto_1fr]">
      <div className="rounded-panel bg-canvas p-3 text-sm">
        <span className="sub block text-xs">기존 방식</span>
        {b.before}
      </div>
      <ArrowRight
        size={18}
        className="mx-auto rotate-90 self-center text-muted sm:rotate-0"
      />
      <div
        className={"rounded-panel border-2 p-3 text-sm " + borders[row.role]}
      >
        <span className="sub block text-xs">이 논문</span>
        <After text={b.after} part={b.changedPart} role={row.role} />
      </div>
    </div>
  );
}

/** Background → method steps → conclusion, as a three-step diagram. */
function ResearchFlow({ row }: { row: PaperDigest }) {
  const f = row.flow!;
  const box = "rounded-panel p-3 text-sm leading-relaxed";
  const arrow = (
    <ArrowRight
      size={18}
      className="mx-auto rotate-90 self-center text-muted md:rotate-0"
    />
  );
  return (
    <section>
      <h4 className="sub mb-2 text-xs font-semibold">연구 흐름</h4>
      <div className="grid items-stretch gap-2 md:grid-cols-[1fr_auto_1.3fr_auto_1fr]">
        <div className={box + " bg-canvas"}>
          <span className="sub mb-1 block text-xs font-semibold">
            ① 연구 배경
          </span>
          {f.background}
        </div>
        {arrow}
        <div className={box + " border"}>
          <span className="sub mb-1 block text-xs font-semibold">
            ② 방법·실험
          </span>
          {f.steps.length ? (
            <ol className="space-y-1.5">
              {f.steps.map((step, i) => (
                <li key={i} className="flex gap-2">
                  <span
                    className={
                      "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-paper " +
                      colors[row.role]
                    }
                  >
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          ) : (
            <span className="sub">정보 없음</span>
          )}
        </div>
        {arrow}
        <div className={box + " border-2 " + borders[row.role]}>
          <span className="sub mb-1 block text-xs font-semibold">
            ③ 결과·결론
          </span>
          {f.conclusion}
          <Cite ids={row.evidenceIds} />
        </div>
      </div>
    </section>
  );
}

function Bars({ k }: { k: KeyNumber }) {
  const top = Math.max(Math.abs(k.value), Math.abs(k.baseline ?? 0)) || 1;
  const bar = (label: string, v: number, mine: boolean) => (
    <div className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-2 text-xs">
      <span className="sub">{label}</span>
      <span className="h-2.5 rounded-full bg-line">
        <span
          className={
            "block h-full rounded-full " + (mine ? "bg-accent" : "bg-origin")
          }
          style={{ width: Math.max(4, (Math.abs(v) / top) * 100) + "%" }}
        />
      </span>
      <span className="font-mono">
        {v}
        {k.unit}
      </span>
    </div>
  );
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">
        {k.metric}
        {!k.higherIsBetter && (
          <span className="sub ml-2 text-xs">낮을수록 좋음</span>
        )}
        <Cite ids={[k.evidenceId]} />
      </p>
      {k.baseline !== null && bar("비교 대상", k.baseline, false)}
      {bar("이 논문", k.value, true)}
    </div>
  );
}

const chipStyle = {
  datasets: "border-turn/50",
  models: "border-standard/50",
  comparedWith: "border-line",
};
const chipLabel = {
  datasets: "데이터셋",
  models: "모델",
  comparedWith: "비교 대상",
};

function Legacy({ row }: { row: PaperDigest }) {
  const labels = {
    background: "연구 배경",
    setup: "실험 조건",
    baseline: "비교 대상",
    results: "정량 근거",
    limitations: "한계와 과제",
  };
  return (
    <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
      {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
        <div key={k} className="rounded-panel bg-canvas p-3">
          <dt className="sub text-xs">{labels[k]}</dt>
          <dd className="mt-1">
            {row.summary![k]}
            <Cite ids={row.evidenceIds} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** One paper at a glance: Korean line, English TL;DR, before → after, numbers, setup, limits. */
export function Summary({
  row,
  abstract,
}: {
  row?: PaperDigest;
  abstract?: string;
}) {
  const [full, expand] = useState(false);
  if (!row)
    return (
      <p className="sub mt-3 text-sm">
        정리 정보 없음 · 근거가 부족해 요약하지 않았어요.
      </p>
    );
  if (!row.tldrEn && row.summary) return <Legacy row={row} />;
  const setup = row.setup;
  const kinds = (["datasets", "models", "comparedWith"] as const).filter(
    (k) => setup?.[k]?.length,
  );
  return (
    <div className="mt-3 space-y-4">
      {row.auto && (
        <p className="rounded-panel bg-frontier/10 px-3 py-2 text-xs text-ink">
          한국어 요약을 만들지 못해 초록 원문 문장을 배경 → 방법 → 결과 순서로
          나눠 보여줘요. 다시 열면 요약을 다시 시도해요.
        </p>
      )}
      {row.oneLineKo && (
        <p className="font-semibold leading-relaxed">
          {row.oneLineKo}
          <Cite ids={row.evidenceIds} />
        </p>
      )}
      {row.tldrEn && (
        <div className="rounded-panel bg-canvas px-4 py-3 text-sm">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 rounded bg-ink px-1.5 text-[11px] font-bold text-paper">
              TL;DR
            </span>
            <p className="flex-1 leading-relaxed">{row.tldrEn}</p>
            {abstract && (
              <button
                className="shrink-0 text-xs text-accent"
                aria-expanded={full}
                onClick={() => expand(!full)}
              >
                {full ? "초록 닫기" : "원문 초록 보기"}
              </button>
            )}
          </div>
          {full && (
            <p className="sub mt-3 border-t pt-3 leading-relaxed">{abstract}</p>
          )}
        </div>
      )}
      {row.flow && <ResearchFlow row={row} />}
      {row.beforeAfter && (
        <section>
          <h4 className="sub mb-2 text-xs font-semibold">기존 방식과 비교</h4>
          <BeforeAfter row={row} />
        </section>
      )}
      {!!row.keyNumbers?.length && (
        <section className="space-y-3">
          <h4 className="sub text-xs font-semibold">핵심 수치</h4>
          {row.keyNumbers.map((k, i) => (
            <Bars key={i} k={k} />
          ))}
        </section>
      )}
      {!!kinds.length && (
        <section className="space-y-2">
          <h4 className="sub text-xs font-semibold">실험 조건</h4>
          {kinds.map((k) => (
            <div
              key={k}
              className="flex flex-wrap items-center gap-1.5 text-xs"
            >
              <span className="sub w-16">{chipLabel[k]}</span>
              {setup![k].map((x) => (
                <span
                  key={x}
                  className={
                    "rounded-full border px-2 py-0.5 font-mono " + chipStyle[k]
                  }
                >
                  {x}
                </span>
              ))}
            </div>
          ))}
        </section>
      )}
      {!!row.limitations?.length && (
        <section>
          <h4 className="sub mb-2 text-xs font-semibold">
            한계
            {row.limitationSource && (
              <span className="ml-2 font-normal">
                ·{" "}
                {row.limitationSource === "review"
                  ? "리뷰어 지적"
                  : "저자 자기 보고"}
              </span>
            )}
          </h4>
          <ul className="space-y-1 text-sm">
            {row.limitations.map((l) => (
              <li key={l} className="flex items-start gap-2">
                <TriangleAlert
                  size={15}
                  className="mt-0.5 shrink-0 text-frontier"
                />
                {l}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
