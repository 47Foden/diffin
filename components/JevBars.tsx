import type {
  Verdict,
  JevRelation,
  TimelineNode,
  ScopeKind,
  Domain,
} from "@/types";

export const scopeLabel: Record<ScopeKind, string> = {
  core: "핵심 발전",
  domain_transfer: "분야 확장",
  application: "응용",
};
export const domainLabel: Record<Domain, string> = {
  nlp: "NLP",
  vision: "Vision",
  speech: "Speech",
  multimodal: "Multimodal",
  general: "범용",
};

const pct = (x: number) => Math.round(x * 100);
const bandLabel: Record<Verdict["band"], [string, string]> = {
  accept: ["채택", "bg-standard/15 text-standard"],
  review: ["검토 필요", "bg-frontier/15 text-frontier"],
  reject: ["제외 권장", "bg-line text-muted"],
};
const relationLabel: Record<JevRelation, string> = {
  replaces: "대체",
  extends: "확장",
  applies: "적용",
  compares: "비교",
  mentions: "언급",
};
const relationColor: Record<JevRelation, string> = {
  replaces: "bg-turn",
  extends: "bg-standard",
  applies: "bg-frontier",
  compares: "bg-origin",
  mentions: "bg-line",
};

/** One horizontal bar: label, track, value in %. */
export function Bar({
  label,
  value,
  hint,
  tone = "bg-accent",
}: {
  label: string;
  value: number;
  hint?: string;
  tone?: string;
}) {
  return (
    <div
      className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-2 text-xs"
      title={hint}
    >
      <span className="sub">{label}</span>
      <span
        className="h-2.5 rounded-full bg-line"
        role="img"
        aria-label={label + " " + pct(value) + "%"}
      >
        <span
          className={"block h-full rounded-full " + tone}
          style={{ width: Math.max(2, pct(value)) + "%" }}
        />
      </span>
      <span className="text-right font-mono">{pct(value)}</span>
    </div>
  );
}

/** Relation probabilities as one stacked bar with a legend. */
function RelationBar({
  title,
  probabilities,
}: {
  title: string;
  probabilities: Record<JevRelation, number>;
}) {
  const keys = Object.keys(relationLabel) as JevRelation[];
  const total = keys.reduce((a, k) => a + (probabilities[k] || 0), 0) || 1;
  return (
    <div className="text-xs">
      <p className="sub mb-1.5">{title}</p>
      <div className="flex h-3 overflow-hidden rounded-full bg-line">
        {keys.map((k) => (
          <span
            key={k}
            className={relationColor[k]}
            style={{ width: (100 * (probabilities[k] || 0)) / total + "%" }}
            title={relationLabel[k] + " " + pct(probabilities[k] || 0) + "%"}
          />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
        {keys.map((k) => (
          <span key={k} className="flex items-center gap-1">
            <i className={"size-2 rounded-full " + relationColor[k]} />
            {relationLabel[k]}{" "}
            <span className="font-mono">{pct(probabilities[k] || 0)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** A stacked bar of named parts with a legend. */
function StackBar({
  title,
  parts,
}: {
  title: string;
  parts: { label: string; value: number; tone: string }[];
}) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div className="text-xs">
      <p className="sub mb-1.5">{title}</p>
      <div className="flex h-3 overflow-hidden rounded-full bg-line">
        {parts.map((p) => (
          <span
            key={p.label}
            className={p.tone}
            style={{ width: (100 * p.value) / total + "%" }}
            title={p.label + " " + pct(p.value) + "%"}
          />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
        {parts.map((p) => (
          <span key={p.label} className="flex items-center gap-1">
            <i className={"size-2 rounded-full " + p.tone} />
            {p.label} <span className="font-mono">{pct(p.value)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Everything JEV decided about one paper, as horizontal bars. */
export function JevPanel({ v }: { v: Verdict }) {
  const [label, tone] = bandLabel[v.band];
  return (
    <section className="rounded-panel bg-canvas p-4">
      <h4 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        JEV 추천 확률
        <span className={"rounded px-2 py-0.5 text-xs " + tone}>{label}</span>
        <span className="sub text-xs font-normal">
          TypeSafe 의사결정 모델 · 확률(%)
        </span>
      </h4>
      <div className="mt-3 space-y-2">
        {v.fitsFocus !== undefined && (
          <Bar
            label="알고 싶은 방향 일치"
            value={v.fitsFocus}
            hint="학생이 적은 발전 방향에 해당하는 연구일 확률"
          />
        )}
        <Bar
          label="같은 연구 흐름"
          value={v.sameLine}
          hint="원조 논문의 방법을 직접 이어받는 연구일 확률"
        />
        {v.continues !== undefined && (
          <Bar
            label="앞 단계 계승"
            value={v.continues}
            hint="바로 앞 단계 논문을 이어받거나 그 한계를 개선할 확률"
            tone="bg-turn"
          />
        )}
        <Bar
          label="대체·확장 관계"
          value={
            v.relation.probabilities.replaces + v.relation.probabilities.extends
          }
          hint="원조 논문과의 관계가 대체 또는 확장일 확률"
          tone="bg-standard"
        />
        <Bar
          label="한계 해결"
          value={v.solvesLimit}
          hint="원조 방식의 한계를 해결하는 새 방법을 제안할 확률"
          tone="bg-standard"
        />
        <Bar
          label="변화 크기"
          value={v.changeSize}
          hint="설정 조정(0) → 새 패러다임(100)"
          tone="bg-frontier"
        />
        <Bar
          label="근거 강도"
          value={v.evidence}
          hint="근거 없음(0) → 인용 문장에서 명시(100)"
          tone="bg-frontier"
        />
        <Bar
          label="학부생 이해도"
          value={v.undergradFit}
          hint="매우 어려움(0) → 쉬움(100)"
          tone="bg-origin"
        />
      </div>
      <div className="mt-4 space-y-3">
        <RelationBar
          title="원조 논문과의 관계"
          probabilities={v.relation.probabilities}
        />
        {v.previousRelation && (
          <RelationBar
            title="앞 단계 논문과의 관계"
            probabilities={v.previousRelation.probabilities}
          />
        )}
      </div>
    </section>
  );
}

/** Timeline-level check: coherence of the whole line and averages over the steps. */
export function JevSummary({
  timeline,
  coherence,
}: {
  timeline: TimelineNode[];
  coherence?: number;
}) {
  const judged = timeline.filter((n) => n.jev);
  if (!judged.length && coherence === undefined) return null;
  const avg = (xs: number[]) =>
    xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const cont = judged.flatMap((n) =>
    n.jev!.continues !== undefined ? [n.jev!.continues] : [],
  );
  const accepted = judged.filter((n) => n.jev!.band === "accept").length;
  return (
    <div className="mb-5 rounded-panel bg-canvas p-4">
      <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
        JEV 타임라인 검증
        <span className="sub text-xs font-normal">
          {accepted}/{judged.length}편 채택 · 확률(%)
        </span>
      </p>
      <div className="space-y-2">
        {coherence !== undefined && (
          <Bar
            label="흐름 일관성"
            value={coherence}
            hint="5편이 하나의 발전 흐름을 이루는 정도"
          />
        )}
        {!!judged.length && (
          <Bar
            label="평균 같은 흐름"
            value={avg(judged.map((n) => n.jev!.sameLine))}
            tone="bg-standard"
          />
        )}
        {!!cont.length && (
          <Bar label="평균 앞 단계 계승" value={avg(cont)} tone="bg-turn" />
        )}
      </div>
    </div>
  );
}
