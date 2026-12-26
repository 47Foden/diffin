"use client";
import { useEffect } from "react";
import { X } from "lucide-react";
import { JevPanel, scopeLabel, domainLabel } from "./JevBars";
import type { Verdict, ScopeKind, Domain } from "@/types";

export type Reason = {
  title: string;
  year: number;
  /** Why the paper was picked, in short sentences. */
  reasons: string[];
  jev?: Verdict;
  scope?: { kind: ScopeKind; domain: Domain; source: "jev" | "llm" };
};

/** Side panel: why a paper was recommended, with JEV's probabilities when it judged it. */
export default function ReasonDrawer({
  item,
  close,
}: {
  item: Reason | null;
  close: () => void;
}) {
  useEffect(() => {
    if (!item) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [item, close]);
  if (!item) return null;
  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal>
      <button
        aria-label="닫기"
        className="absolute inset-0 bg-ink/20"
        onClick={close}
      />
      <aside className="absolute right-0 top-0 h-full w-full max-w-[420px] overflow-y-auto border-l bg-paper p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="sub text-xs">추천된 이유 · {item.year}</p>
            <h3 className="mt-1 font-mono text-sm font-bold">{item.title}</h3>
          </div>
          <button aria-label="닫기" onClick={close} className="sub shrink-0">
            <X size={18} />
          </button>
        </div>
        {!!item.reasons.length && (
          <ul className="mt-4 space-y-1.5 text-sm">
            {item.reasons.map((r) => (
              <li key={r} className="flex gap-2">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                {r}
              </li>
            ))}
          </ul>
        )}
        {item.scope && (
          <p className="mt-3 text-xs">
            <span className="rounded bg-standard/15 px-1.5 py-0.5 text-standard">
              {scopeLabel[item.scope.kind]} · {domainLabel[item.scope.domain]}
            </span>
            <span className="sub ml-2">
              {item.scope.source === "jev" ? "JEV 판정" : "LLM 판정"}
            </span>
          </p>
        )}
        <div className="mt-5">
          {item.jev ? (
            <JevPanel v={item.jev} />
          ) : (
            <p className="sub rounded-panel bg-canvas p-4 text-xs">
              이 논문은 JEV 확률이 없어요. TYPESAFE_API_KEY가 설정되면 후보마다
              추천 확률을 계산해 여기에 보여 줘요.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
