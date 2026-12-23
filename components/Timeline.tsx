"use client";
import SignalBadges from "./SignalBadges";
import { useState } from "react";
import type { Card, TimelineNode } from "@/types";
import { Badge, Summary } from "./PaperSummary";
import { Cite } from "./Evidence";
import { BookOpen } from "lucide-react";
export default function Timeline({
  nodes,
  card,
}: {
  nodes: TimelineNode[];
  card: Card;
}) {
  const [id, pick] = useState("");
  const selected = nodes.find((n) => n.paperId === id);
  const row = card.layer4.find((r) => r.paperId === id);
  const lecture = card.evidences.find((e) => e.type === "lecture");
  const url = card.evidences.find(
    (e) => e.paperId === id && e.type === "paper",
  )?.url;
  return (
    <div className={"grid gap-5 " + (selected ? "lg:grid-cols-2" : "")}>
      <div className="min-w-0">
        <div className="sub mb-5 flex items-center gap-2">
          <i className="size-3 rounded-full border-2 border-dashed border-frontier" />
          최전선 · 아직 검증 중인 연구
        </div>
        {lecture && (
          <div className="mb-3 flex items-center gap-2 text-accent">
            <BookOpen size={16} />
            강의 p.{lecture.page}
            <Cite ids={[lecture.id]} />
          </div>
        )}
        <ol>
          {nodes.map((n) => (
            <li
              key={n.paperId}
              className="relative ml-2 border-l pl-5 pb-3 last:border-transparent"
            >
              <span
                className={
                  "absolute -left-2 top-4 size-4 rounded-full border-2 bg-paper " +
                  (n.role === "최전선"
                    ? "border-dashed border-frontier"
                    : "border-origin")
                }
              />
              <button
                onClick={() => pick(n.paperId)}
                aria-pressed={id === n.paperId}
                className="w-full rounded-panel border p-3 text-left hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent/5"
              >
                <strong className="mr-3">{n.year}</strong>
                <Badge role={n.role} />
                {n.relaxed && (
                  <span className="sub ml-2 rounded bg-line/60 px-2">
                    근거 약함
                  </span>
                )}
                <span className="my-2 block font-mono text-sm font-semibold">
                  {n.title}
                </span>
                <span className="sub">{n.changed}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      {selected && (
        <aside className="min-w-0 rounded-panel border p-4" aria-live="polite">
          <Badge role={selected.role} />
          <h3 className="my-3 font-mono text-sm font-semibold">
            {selected.title}
          </h3>
          <SignalBadges signals={selected.signals} />
          <Summary
            row={row}
            abstract={
              card.evidences.find((e) => e.paperId === id && e.type === "paper")
                ?.text
            }
          />
          {card.evidences
            .filter((e) => e.type === "citation" && e.paperId === id)
            .map((e) => (
              <blockquote className="sub mt-3 border-l-2 pl-3" key={e.id}>
                {e.text}
              </blockquote>
            ))}
          {url?.startsWith("https://arxiv.org/abs/") && (
            <a
              className="mt-3 block text-sm text-accent"
              target="_blank"
              rel="noreferrer"
              href={
                "https://www.alphaxiv.org/abs/" +
                encodeURIComponent(url.split("/").pop()!)
              }
            >
              alphaXiv ↗
            </a>
          )}
          {url && /^https?:\/\//.test(url) && (
            <a
              className="mt-3 block text-sm text-accent"
              href={url}
              target="_blank"
              rel="noreferrer"
            >
              논문 원문 ↗
            </a>
          )}
        </aside>
      )}
    </div>
  );
}
