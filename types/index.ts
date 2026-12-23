export type Paper = {
  id: string;
  title: string;
  year: number;
  abstract: string;
  citationCount: number;
  venue: string;
  url: string;
  source: "s2" | "arxiv" | "crossref";
  doi?: string;
  passages?: string[];
};
export type Citation = {
  paper: Paper;
  contexts: string[];
  intents: string[];
  isInfluential: boolean;
  origin?: "html" | "pdf";
};
export type Relation = {
  paperId: string;
  relation: "확장" | "대체" | "비교" | "단순 언급";
  changed: string;
  reason: string;
  evidence: string[];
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
export type Discovery = {
  provider: "open" | "s2";
  seed: Paper;
  seedSource: string;
  related: Paper[];
  reason?: string;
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
  };
  layer4: {
    paperId: string;
    role: Role;
    summary: Record<
      "background" | "setup" | "baseline" | "results" | "limitations",
      string
    >;
    limitationSource: "review" | "author" | null;
    evidenceIds: string[];
  }[];
};
export type Concept = {
  concept: string;
  englishTerm: string;
  summary: string;
  pages: number[];
  activity?: "high" | "normal" | "unknown";
};
