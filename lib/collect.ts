import type { Lineage } from "./lineage";
import { findSurvey, findFrontier } from "./semanticScholar";
import { searchArxiv } from "./arxiv";
import { normalize, getReviews, type Review } from "./openreview";
import type { Paper, Citation } from "@/types";
import manual from "@/data/adoption.json";
export type Adoption = { name: string; source: string; url: string };
export type Reviews = Record<string, Review[] | null>;
export type Adoptions = Record<string, Adoption[]>;
export const getAdoption = (title: string): Adoption[] =>
  manual.find(
    (a) => a.paperTitle && normalize(a.paperTitle) === normalize(title),
  )?.adoptedBy || [];
export async function collect(
  term: string,
  seed: Paper,
  followups: Citation[],
  open?: Lineage["open"],
) {
  const papers = [seed, ...followups.map((c) => c.paper)];
  const reviews: Reviews = {},
    adoption: Adoptions = {};
  papers.forEach((p) => (adoption[p.id] = getAdoption(p.title)));
  const [survey, arxiv] = await Promise.all([
    open ? open.survey : findSurvey(term),
    open ? open.arxiv : searchArxiv(term),
    Promise.all(
      papers
        .slice(0, 4)
        .map(async (p) => (reviews[p.id] = await getReviews(p.title))),
    ),
  ]);
  return {
    seed,
    followups,
    survey,
    frontier: findFrontier(followups),
    arxiv,
    reviews,
    adoption,
  };
}
