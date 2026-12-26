export type Paper = {
  id: string;
  title: string;
  year: number;
  abstract: string;
  citationCount: number;
  venue: string;
  url: string;
  source: "s2" | "arxiv";
  doi?: string;
  passages?: string[];
  /** arXiv ID when the paper also exists on arXiv (used to read its full text). */
  arxivId?: string;
  /** S2 TLDR (one-sentence summary), when S2 has one. */
  tldr?: string;
  /** SPECTER2 cosine similarity to the origin paper (S2 embeddings), 0–1. */
  similarity?: number;
  /** IDs of the origin and other candidate papers this paper cites (checked on S2). */
  refs?: string[];
};
export type Citation = {
  paper: Paper;
  contexts: string[];
  intents: string[];
  isInfluential: boolean;
  origin?: "html" | "pdf";
  /** Who suggested this follow-up: the LLM lineage proposal or the citation graph. */
  proposedBy?: "llm" | "graph" | "similar" | "survey" | "recent";
  /** Whether the follow-up was confirmed to cite the seed. Undefined means it came from a citation API. */
  cites?: boolean;
  /** LLM hypothesis of what changed (unverified). */
  hypothesis?: string;
};
export type Relation = {
  paperId: string;
  relation: "확장" | "대체" | "비교" | "단순 언급";
  changed: string;
  reason: string;
  evidence: string[];
  evidenceSource?: "citation" | "passage" | "abstract";
  confidence?: "high" | "medium" | "low";
};
export type Signals = {
  relation: boolean;
  verified: boolean;
  adopted: boolean;
  suitable: boolean;
};
export type Role = "원조" | "전환점" | "표준" | "최전선";
export type TimelineNode = {
  paperId: string;
  role: Role;
  year: number;
  title: string;
  changed: string;
  signals: Signals;
  relaxed?: boolean;
  /** SPECTER2 similarity to the origin, when S2 has embeddings. */
  similarity?: number;
  /** Checked citation links: cites the origin, and the closest earlier timeline paper it cites. */
  cites?: { origin: boolean; previous?: string };
  /** JEV (TypeSafe decision model) verdict for this step, when TYPESAFE_API_KEY is set. */
  jev?: Verdict;
};
/** Relations JEV chooses between (to the origin, and to the previous step). */
export type JevRelation =
  "replaces" | "extends" | "applies" | "compares" | "mentions";
/** JEV's answers for one candidate paper. Probabilities and scores are 0–1. */
export type Verdict = {
  /** P(the paper directly continues the origin's method). */
  sameLine: number;
  paperType: { choice: string; probabilities: Record<string, number> };
  relation: { choice: JevRelation; probabilities: Record<JevRelation, number> };
  /** P(it proposes a fix for a limitation of the origin's approach). */
  solvesLimit: number;
  /** Size of the change, scores normalised to 0–1 (minor tweak → new paradigm). */
  changeSize: number;
  /** Strength of the evidence (none → stated in a citation sentence). */
  evidence: number;
  /** How easily an undergraduate with the lecture can follow it. */
  undergradFit: number;
  /** Judged against the previous timeline step (set after the chain is built). */
  continues?: number;
  previousRelation?: {
    choice: JevRelation;
    probabilities: Record<JevRelation, number>;
  };
  /** accept: confident; review: unsure (LLM relation decides); reject: off the line. */
  band: "accept" | "review" | "reject";
};
export type Evidence = {
  id: string;
  type: "lecture" | "paper" | "citation" | "review" | "adoption" | "explainer";
  text: string;
  url: string;
  page?: number;
  paperId?: string;
};
export type Purpose = "flow" | "latest";
export type Provider = "s2" | "arxiv";
export type RelatedPaper = Paper & {
  /** Why it is listed: keyword match, cites the seed, or an LLM suggestion whose citation was not confirmed. */
  why?: "keyword" | "cites" | "llm-unverified" | "similar";
  /** One-line Korean description written from the abstract. */
  ko?: string;
};
export type Discovery = {
  /** "open" is the legacy name of the arXiv provider in saved snapshots. */
  provider: Provider | "open";
  seed: Paper;
  seedSource: string;
  related: RelatedPaper[];
  reason?: string;
};
export type KeyNumber = {
  metric: string;
  baseline: number | null;
  value: number;
  unit: string;
  higherIsBetter: boolean;
  evidenceId: string;
};
export type PaperDigest = {
  paperId: string;
  role: Role;
  evidenceIds: string[];
  limitationSource: "review" | "author" | null;
  /** Built from the paper's own sentences because the model summary failed. */
  auto?: boolean;
  tldrEn?: string;
  oneLineKo?: string;
  /** Research flow: background → method steps → conclusion. */
  flow?: { background: string; steps: string[]; conclusion: string };
  beforeAfter?: { before: string; after: string; changedPart: string };
  keyNumbers?: KeyNumber[];
  setup?: { datasets: string[]; models: string[]; comparedWith: string[] };
  limitations?: string[];
  /** Legacy text summary kept for saved demo snapshots. */
  summary?: Record<
    "background" | "setup" | "baseline" | "results" | "limitations",
    string
  >;
};
export type Card = {
  discovery?: Discovery;
  curated?: boolean;
  concept: string;
  purpose: Purpose;
  timeline: TimelineNode[];
  evidences: Evidence[];
  layer1: { text: string; evidenceIds: string[] };
  layer2: {
    problem: string;
    solution: string;
    terms: { term: string; desc: string; lecturePage?: number }[];
    quiz: { question: string; answer: boolean; explain: string };
    evidenceIds: string[];
  } | null;
  layer4: PaperDigest[];
  /** JEV's judgement of the whole timeline. */
  judge?: { coherence: number; model: string };
};
export type Concept = {
  concept: string;
  englishTerm: string;
  summary: string;
  pages: number[];
  activity?: "high" | "normal" | "unknown";
};
