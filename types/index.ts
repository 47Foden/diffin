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
  proposedBy?: "llm" | "graph" | "similar" | "survey" | "recent" | "focus";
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
  /** arXiv ID, to read the paper's full text. */
  arxivId?: string;
  /** Checked citation links: cites the origin, and the closest earlier timeline paper it cites. */
  cites?: { origin: boolean; previous?: string };
  /** JEV (TypeSafe decision model) verdict for this step, when TYPESAFE_API_KEY is set. */
  jev?: Verdict;
  /** Core development, transfer to another field, or an application; and the field. */
  scope?: {
    kind: ScopeKind;
    domain: Domain;
    source: "jev" | "llm";
    /** P(the step fits the direction the student asked for), when one was given. */
    fits?: number;
  };
};
/** The student's direction ("알고 싶은 방향"), read into a field, an aspect and search queries. */
export type Focus = {
  text: string;
  domain: Domain | null;
  aspect: string;
  queries: string[];
  source: "llm" | "rules";
};
export type ScopeKind = "core" | "domain_transfer" | "application";
export type Domain = "nlp" | "vision" | "speech" | "multimodal" | "general";
/** How a candidate relates to the concept's mechanism (JEV probabilities or an LLM answer). */
export type Scope = {
  /** P(the paper uses or improves the defined mechanism). */
  usesMechanism: number;
  scope: Record<ScopeKind, number>;
  domain: Domain;
  source: "jev" | "llm";
  /** P(the paper fits the student's direction), when one was given. */
  fitsFocus?: number;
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
  /** P(it uses or improves the concept's mechanism, as defined in one sentence). */
  usesMechanism?: number;
  /** P(the paper fits the student's direction), when one was given. */
  fitsFocus?: number;
  scope?: { choice: ScopeKind; probabilities: Record<ScopeKind, number> };
  domain?: { choice: Domain; probabilities: Record<Domain, number> };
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
  /** Why it is worth reading next to the timeline (short tags, computed in code). */
  reasons?: string[];
  /** One Korean sentence on why to read it with the timeline (LLM, from the abstract). */
  whyRead?: string;
  /** What it builds on (a timeline paper and the part it takes), how it advanced it, and
   *  the research trend it came out of (LLM, from the abstract). */
  buildsOn?: string;
  advance?: string;
  trend?: string;
  /** JEV verdict and scope for the paper, when it was judged as a candidate. */
  jev?: Verdict;
  scope?: Scope;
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
  /** The paper's key concept or working principle, one sentence. */
  principle?: string;
  /** Main changes and advances over the step before it. */
  advances?: string[];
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
/** A paper's model and experiments as diagrams, tables and charts (lib/steps/visual.ts). */
export type PaperVisual = {
  paperId: string;
  /** What the drawing was read from: the paper body, or only its abstract. */
  source: "fulltext" | "abstract";
  /** Model structure: input → blocks → output. */
  architecture?: {
    input: string;
    blocks: { name: string; role: string }[];
    output: string;
  };
  /** Experiment procedure, in order. */
  procedure?: { step: string; detail: string }[];
  /** Experiment setup table. */
  setup?: {
    datasets: { name: string; task: string }[];
    baselines: string[];
    metrics: string[];
    training: string[];
  };
  /** Main results: one bar chart per table (numbers checked against the text). */
  results?: {
    title: string;
    metric: string;
    unit: string;
    higherIsBetter: boolean;
    rows: { method: string; value: number; ours: boolean }[];
  }[];
  /** Ablation: what each part contributes. */
  ablation?: {
    metric: string;
    unit: string;
    higherIsBetter: boolean;
    rows: { variant: string; value: number; full: boolean }[];
  };
  takeaways?: string[];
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
  /** The one-sentence mechanism definition the papers were judged against. */
  definition?: string;
  /** The direction the student asked for, as read for searching and judging. */
  focus?: Focus;
};
export type Concept = {
  concept: string;
  englishTerm: string;
  summary: string;
  pages: number[];
  activity?: "high" | "normal" | "unknown";
};
