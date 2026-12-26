"use client";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { PaperVisual as Visual } from "@/types";

/**
 * A paper's model and experiments drawn from its full text: structure diagram, procedure,
 * setup table, result and ablation charts. Loaded when the paper is opened.
 */
export type VisualState =
  | { status: "loading" }
  | { status: "ready"; v: Visual }
  | { status: "failed"; error: string; retry: () => void };
export function usePaperVisual(
  id: string,
  hint: { title?: string; abstract?: string; arxivId?: string },
): VisualState {
  const [state, put] = useState<{ id: string; v?: Visual; error?: string }>({
    id,
  });
  const [attempt, again] = useState(0);
  const { title, abstract, arxivId } = hint;
  useEffect(() => {
    let live = true;
    put({ id });
    fetch("/api/paper/" + encodeURIComponent(id), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, abstract, arxivId }),
    })
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!live) return;
        if (r.ok && d) put({ id, v: d });
        else
          put({
            id,
            error: d?.error || "정리하지 못했어요 (" + r.status + ")",
          });
      })
      .catch(() => live && put({ id, error: "서버에 연결하지 못했어요." }));
    return () => {
      live = false;
    };
  }, [id, title, abstract, arxivId, attempt]);
  if (state.id !== id || (!state.v && !state.error))
    return { status: "loading" };
  if (state.v) return { status: "ready", v: state.v };
  return {
    status: "failed",
    error: state.error!,
    retry: () => again((n) => n + 1),
  };
}

const fmt = (n: number) =>
  Math.abs(n) >= 1000 ? n.toLocaleString() : String(n);

/**
 * Input, the blocks in order, output. The blocks wrap in a grid of readable cards (numbered
 * in processing order) instead of one row of narrow columns.
 */
function Architecture({ a }: { a: NonNullable<Visual["architecture"]> }) {
  const end = "rounded-panel border bg-canvas px-3 py-2 text-sm";
  const down = (
    <ArrowRight size={16} className="mx-auto my-1 rotate-90 text-muted" />
  );
  return (
    <section>
      <h4 className="sub mb-2 text-xs font-semibold">모델 구조</h4>
      {a.input && (
        <div className={end}>
          <span className="sub mr-2 text-[11px] font-semibold">입력</span>
          {a.input}
        </div>
      )}
      {a.input && down}
      <ol
        className={
          "grid gap-2 " +
          (a.blocks.length > 4
            ? "sm:grid-cols-2 lg:grid-cols-3"
            : a.blocks.length > 1
              ? "sm:grid-cols-2"
              : "")
        }
      >
        {a.blocks.map((b, i) => (
          <li
            key={i}
            className="flex gap-2.5 rounded-panel border border-accent/40 bg-accent/5 px-3 py-2.5"
          >
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-bold text-paper">
              {i + 1}
            </span>
            <span className="min-w-0 text-sm">
              <strong className="block break-words font-mono text-xs">
                {b.name}
              </strong>
              <span className="text-xs leading-snug">{b.role}</span>
            </span>
          </li>
        ))}
      </ol>
      {a.output && down}
      {a.output && (
        <div className={end}>
          <span className="sub mr-2 text-[11px] font-semibold">출력</span>
          {a.output}
        </div>
      )}
    </section>
  );
}

function Procedure({ p }: { p: NonNullable<Visual["procedure"]> }) {
  return (
    <section>
      <h4 className="sub mb-2 text-xs font-semibold">실험 과정</h4>
      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {p.map((s, i) => (
          <li key={i} className="flex gap-2 rounded-panel bg-canvas p-3">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-paper">
              {i + 1}
            </span>
            <span className="text-sm">
              <strong className="block">{s.step}</strong>
              <span className="sub text-xs">{s.detail}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Setup({ s }: { s: NonNullable<Visual["setup"]> }) {
  const rows: [string, React.ReactNode][] = [];
  if (s.datasets.length)
    rows.push([
      "데이터셋",
      s.datasets.map((d) => (
        <span key={d.name} className="mr-3 inline-block">
          <span className="font-mono">{d.name}</span>
          {d.task && <span className="sub"> · {d.task}</span>}
        </span>
      )),
    ]);
  if (s.baselines.length) rows.push(["비교 대상", s.baselines.join(", ")]);
  if (s.metrics.length) rows.push(["평가 지표", s.metrics.join(", ")]);
  if (s.training.length) rows.push(["학습 설정", s.training.join(" · ")]);
  return (
    <section>
      <h4 className="sub mb-2 text-xs font-semibold">실험 설정</h4>
      <table className="w-full overflow-hidden rounded-panel border text-left text-sm">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-t first:border-t-0">
              <th className="w-24 bg-canvas px-3 py-2 align-top text-xs font-semibold text-muted">
                {k}
              </th>
              <td className="px-3 py-2">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Horizontal bars from zero; the paper's own method is the highlighted one. */
function BarChart({
  title,
  metric,
  unit,
  higherIsBetter,
  rows,
}: {
  title: string;
  metric: string;
  unit: string;
  higherIsBetter: boolean;
  rows: { label: string; value: number; mine: boolean }[];
}) {
  const max = Math.max(...rows.map((r) => Math.abs(r.value))) || 1;
  return (
    <figure className="rounded-panel border p-3">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <strong>{title}</strong>
        <span className="sub text-xs">
          {metric}
          {unit && " (" + unit + ")"} ·{" "}
          {higherIsBetter ? "높을수록 좋음" : "낮을수록 좋음"}
        </span>
      </figcaption>
      <div className="space-y-1.5">
        {rows.map((r, i) => (
          <div
            key={i}
            className="grid grid-cols-[minmax(6rem,11rem)_1fr_3.5rem] items-center gap-2 text-xs"
            title={r.label + ": " + fmt(r.value) + unit}
          >
            <span
              className={
                "break-words font-mono leading-tight " +
                (r.mine ? "font-bold" : "text-muted")
              }
            >
              {r.label}
            </span>
            <span className="h-3 rounded-full bg-line/40">
              <span
                className={
                  "block h-full rounded-full " +
                  (r.mine ? "bg-accent" : "bg-muted/40")
                }
                style={{ width: (Math.abs(r.value) / max) * 100 + "%" }}
              />
            </span>
            <span
              className={"text-right font-mono " + (r.mine ? "font-bold" : "")}
            >
              {fmt(r.value)}
              {unit}
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export default function PaperVisual({ v }: { v: Visual }) {
  return (
    <div className="mt-4 space-y-5">
      {v.architecture && <Architecture a={v.architecture} />}
      {v.procedure && <Procedure p={v.procedure} />}
      {v.setup && <Setup s={v.setup} />}
      {!!v.results?.length && (
        <section>
          <h4 className="sub mb-2 text-xs font-semibold">주요 결과</h4>
          <div className="grid gap-3 lg:grid-cols-2">
            {v.results.map((r, i) => (
              <BarChart
                key={i}
                title={r.title}
                metric={r.metric}
                unit={r.unit}
                higherIsBetter={r.higherIsBetter}
                rows={r.rows.map((x) => ({
                  label: x.method,
                  value: x.value,
                  mine: x.ours,
                }))}
              />
            ))}
          </div>
        </section>
      )}
      {v.ablation && (
        <section>
          <h4 className="sub mb-2 text-xs font-semibold">
            구성 요소별 기여 (Ablation)
          </h4>
          <BarChart
            title="일부를 빼거나 바꿨을 때"
            metric={v.ablation.metric}
            unit={v.ablation.unit}
            higherIsBetter={v.ablation.higherIsBetter}
            rows={v.ablation.rows.map((x) => ({
              label: x.variant,
              value: x.value,
              mine: x.full,
            }))}
          />
        </section>
      )}
      {!!v.takeaways?.length && (
        <section>
          <h4 className="sub mb-2 text-xs font-semibold">
            실험에서 알 수 있는 점
          </h4>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {v.takeaways.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Placeholder while the paper body is read and drawn. */
export function VisualLoading() {
  return (
    <div className="mt-4 space-y-3" aria-busy>
      <p className="sub text-xs">논문 본문을 읽고 모델·실험을 그리는 중…</p>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-16 animate-pulse rounded-panel bg-canvas" />
      ))}
    </div>
  );
}
