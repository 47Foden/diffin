import { decide, noul, level, type Answer, type Question } from "../jev";
import type {
  Paper,
  Citation,
  Verdict,
  JevRelation,
  ScopeKind,
  Domain,
  Scope,
  Focus,
} from "@/types";
import { scopeKinds, domains } from "./scope";

/**
 * JEV decision items for one candidate paper. Questions are phrased positively (decision
 * models read instructions literally), options carry what / not_for, and score levels go
 * from low to high because the index is the score. Counting and arithmetic stay in code.
 */
const describe = (p: Paper, contexts: string[] = []) => ({
  title: p.title,
  year: p.year,
  abstract: (p.abstract || p.tldr || "").slice(0, 1500),
  ...(p.tldr ? { tldr: p.tldr } : {}),
  ...(contexts.length ? { citation_contexts: contexts.slice(0, 3) } : {}),
});

const relations: Record<JevRelation, unknown> = {
  replaces: {
    what: "기준 논문의 방법을 다른 방법으로 바꾸거나, 그 한계를 해결한 새 방법을 제안함",
    not_for: "같은 방법을 다른 데이터나 분야에 그대로 적용한 경우",
  },
  extends: {
    what: "기준 논문의 방법을 유지하면서 대상·조건·규모를 넓힘",
  },
  applies: { what: "기준 논문의 방법을 다른 분야나 과제에 그대로 적용함" },
  compares: { what: "기준 논문을 비교 대상(baseline)으로만 사용함" },
  mentions: { what: "기준 논문을 배경 설명으로만 언급함" },
};

export const candidateQuestions = (
  concept: string,
  definition?: string,
  focus?: Focus | null,
): Record<string, Question> => ({
  ...(focus
    ? {
        fits_focus: {
          type: "noul" as const,
          instructions:
            "candidate는 학생이 알고 싶은 발전 방향에 해당하는 연구이다: " +
            focus.aspect +
            " (학생 입력: " +
            focus.text +
            ")",
        },
      }
    : {}),
  ...(definition
    ? {
        uses_mechanism: {
          type: "noul" as const,
          instructions:
            "candidate는 다음 메커니즘을 사용하거나 개선한다(제목에 개념 이름이 없어도 된다): " +
            definition,
        },
      }
    : {}),
  scope: {
    type: "choice",
    instructions: "candidate가 '" + concept + "'의 메커니즘과 맺는 범위",
    criteria: {
      core: {
        what: "메커니즘 자체를 발전시킴(구조·연산·학습 방식·효율 개선)",
        not_for: "메커니즘을 그대로 다른 분야나 과제에 쓴 경우",
      },
      domain_transfer: {
        what: "메커니즘을 원래와 다른 분야(예: 언어 → 비전)로 처음 확장함",
      },
      application: { what: "메커니즘을 특정 과제·데이터에 적용함" },
    },
  },
  domain: {
    type: "choice",
    instructions: "candidate의 연구 분야",
    criteria: {
      nlp: { what: "자연어 처리" },
      vision: { what: "컴퓨터 비전" },
      speech: { what: "음성" },
      multimodal: { what: "여러 입력 형태(이미지+텍스트 등)" },
      general: { what: "분야에 묶이지 않는 효율화·이론·학습 방법" },
    },
  },
  same_line: {
    type: "noul",
    instructions:
      "candidate는 origin이 제안한 방법을 직접 이어받아 개선하거나 확장하는 '" +
      concept +
      "' 연구이다",
  },
  paper_type: {
    type: "choice",
    instructions: "candidate 논문의 유형",
    criteria: {
      method: { what: "새로운 방법·모델·알고리즘을 제안함" },
      survey: {
        what: "기존 연구를 정리한 서베이·리뷰",
        not_for: "새 방법을 제안한 논문",
      },
      benchmark: { what: "데이터셋·벤치마크·평가 방법을 제안함" },
      application: { what: "기존 방법을 특정 분야·과제에 적용함" },
      analysis: { what: "기존 방법을 분석·해석함" },
    },
  },
  relation: {
    type: "choice",
    instructions: "candidate가 origin(기준 논문)과 맺는 관계",
    criteria: relations as Record<string, unknown>,
  },
  solves_limit: {
    type: "noul",
    instructions:
      "candidate는 origin 방식의 한계를 해결하는 새 방법을 제안한다",
  },
  change_size: {
    type: "score",
    instructions: "origin 대비 candidate가 바꾼 것의 크기",
    criteria: [
      "하이퍼파라미터·설정 조정",
      "일부 모듈 교체",
      "핵심 연산이나 구조 변경",
      "새로운 패러다임 제시",
    ],
  },
  evidence: {
    type: "score",
    instructions: "candidate가 origin을 이어받았다는 근거의 강도",
    criteria: [
      "근거 없음",
      "초록에서 암시",
      "초록에서 명시",
      "인용 문장에서 명시",
    ],
  },
  undergrad_fit: {
    type: "score",
    instructions:
      "학부 강의 수준의 지식으로 candidate의 핵심을 이해할 수 있는 정도",
    criteria: ["매우 어려움", "어려움", "보통", "쉬움"],
  },
});

const choiceOf = <K extends string>(
  a: Answer | undefined,
  keys: readonly K[],
) =>
  a?.type === "choice" && keys.includes(a.choice as K)
    ? {
        choice: a.choice as K,
        probabilities: Object.fromEntries(
          keys.map((k) => [
            k,
            Math.min(1, Math.max(0, a.probabilities?.[k] ?? 0)),
          ]),
        ) as Record<K, number>,
      }
    : undefined;
const relationKeys = Object.keys(relations) as JevRelation[];

/** accept when confident, review (LLM relation decides) when unsure, reject when off the line. */
export function band(v: Omit<Verdict, "band">): Verdict["band"] {
  const nonMethod =
    v.paperType.choice !== "method" &&
    (v.paperType.probabilities[v.paperType.choice] ?? 0) >= 0.6 &&
    ["survey", "benchmark"].includes(v.paperType.choice);
  // Off the mechanism, or an application of it: not a step in its development.
  const application = (v.scope?.probabilities.application ?? 0) >= 0.6;
  const offMechanism = v.usesMechanism !== undefined && v.usesMechanism <= 0.3;
  // A paper in the student's direction may sit further from the origin (e.g. a vision
  // model several steps after the first Transformer), so the same-line floor is lower.
  const floor = (v.fitsFocus ?? 0) >= 0.6 ? 0.2 : 0.4;
  if (v.sameLine <= floor || nonMethod || application || offMechanism)
    return "reject";
  const changes =
    v.relation.probabilities.replaces + v.relation.probabilities.extends;
  return v.sameLine >= 0.8 && changes >= 0.5 ? "accept" : "review";
}

export async function judgeCandidate(
  concept: string,
  origin: Paper,
  c: Citation,
  definition?: string,
  focus?: Focus | null,
): Promise<Verdict | null> {
  const a = await decide(
    {
      concept,
      ...(definition ? { definition } : {}),
      ...(focus ? { direction: focus.aspect } : {}),
      origin: describe(origin),
      candidate: describe(c.paper, c.contexts),
    },
    candidateQuestions(concept, definition, focus),
  );
  if (!a) return null;
  const sameLine = noul(a.same_line);
  const relation = choiceOf(a.relation, relationKeys);
  const paperType = choiceOf(a.paper_type, [
    "method",
    "survey",
    "benchmark",
    "application",
    "analysis",
  ] as const);
  if (sameLine === undefined || !relation || !paperType) return null;
  const scope = choiceOf(a.scope, scopeKinds);
  const domain = choiceOf(a.domain, domains);
  const usesMechanism = noul(a.uses_mechanism);
  const fitsFocus = focus ? noul(a.fits_focus) : undefined;
  const v = {
    ...(fitsFocus !== undefined ? { fitsFocus } : {}),
    sameLine,
    paperType,
    relation,
    ...(usesMechanism !== undefined ? { usesMechanism } : {}),
    ...(scope ? { scope } : {}),
    ...(domain ? { domain } : {}),
    solvesLimit: noul(a.solves_limit) ?? 0,
    changeSize: level(a.change_size, 4) ?? 0,
    evidence: level(a.evidence, 4) ?? 0,
    undergradFit: level(a.undergrad_fit, 4) ?? 0,
  };
  return { ...v, band: band(v) };
}

/** Judges many candidates (four requests at a time, see lib/jev.ts). */
export async function judgeAll(
  concept: string,
  origin: Paper,
  rows: Citation[],
  into: Map<string, Verdict>,
  definition?: string,
  focus?: Focus | null,
) {
  await Promise.all(
    rows
      .filter((c) => !into.has(c.paper.id))
      .map(async (c) => {
        const v = await judgeCandidate(concept, origin, c, definition, focus);
        if (v) into.set(c.paper.id, v);
      }),
  );
  return into;
}

/** Does each step continue the one before it? Judged on the finished chain. */
export async function judgePair(
  concept: string,
  origin: Paper,
  previous: Paper,
  c: Citation,
) {
  const a = await decide(
    {
      concept,
      origin: describe(origin),
      previous: describe(previous),
      candidate: describe(c.paper, c.contexts),
    },
    {
      continues: {
        type: "noul",
        instructions:
          "candidate는 previous의 방법을 이어받거나 previous의 한계를 개선한다",
      },
      previous_relation: {
        type: "choice",
        instructions: "candidate가 previous(기준 논문)와 맺는 관계",
        criteria: relations as Record<string, unknown>,
      },
    },
  );
  if (!a) return null;
  const continues = noul(a.continues);
  const previousRelation = choiceOf(a.previous_relation, relationKeys);
  return continues === undefined ? null : { continues, previousRelation };
}

/** How well the whole timeline reads as one line of development, 0–1. */
export async function judgeTimeline(concept: string, papers: Paper[]) {
  const a = await decide(
    {
      concept,
      timeline: papers.map((p, i) => ({ step: i + 1, ...describe(p) })),
    },
    {
      coherence: {
        type: "score",
        instructions:
          "timeline의 논문들이 연도순으로 '" +
          concept +
          "'의 하나의 연구 발전 흐름을 이룬다",
        criteria: [
          "서로 관련 없음",
          "주제만 같음",
          "대체로 이어짐",
          "단계마다 앞 연구를 발전시킴",
        ],
      },
    },
  );
  return level(a?.coherence, 4);
}

/** The scope part of a JEV verdict, in the shape the chain's balance rules use. */
export function scopeFromVerdict(v: Verdict): Scope | undefined {
  if (!v.scope) return undefined;
  return {
    usesMechanism: v.usesMechanism ?? v.sameLine,
    scope: v.scope.probabilities as Record<ScopeKind, number>,
    domain: (v.domain?.choice || "general") as Domain,
    source: "jev",
    ...(v.fitsFocus !== undefined ? { fitsFocus: v.fitsFocus } : {}),
  };
}
