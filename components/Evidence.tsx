"use client";
import { createContext, useContext, useRef, useState } from "react";
import { BookOpenText, X } from "lucide-react";
import type { Evidence } from "@/types";
export const Sources = createContext<(ids: string[]) => void>(() => {});
export function Cite({ ids }: { ids: string[] }) {
  const show = useContext(Sources);
  return ids.length ? (
    <button
      aria-label="출처 보기"
      className="mx-1 inline-flex rounded p-1 align-middle text-accent hover:bg-accent/10"
      onClick={() => show(ids)}
    >
      <BookOpenText size={16} />
    </button>
  ) : null;
}
export function EvidencePanel({
  items,
  children,
}: {
  items: Evidence[];
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    [ids, set] = useState<string[]>([]);
  return (
    <Sources.Provider
      value={(values) => {
        set(values);
        ref.current?.showModal();
      }}
    >
      {children}
      <dialog
        ref={ref}
        aria-label="출처 원문"
        className="m-0 ml-auto h-dvh max-h-none w-full max-w-md bg-paper px-6 text-ink backdrop:bg-ink/20"
        onClick={(e) => {
          if (
            e.target === ref.current &&
            e.clientX < ref.current.getBoundingClientRect().left
          )
            ref.current.close();
        }}
      >
        <header className="sticky top-0 flex items-center justify-between bg-paper py-5">
          <strong>출처 원문</strong>
          <button aria-label="닫기" onClick={() => ref.current?.close()}>
            <X />
          </button>
        </header>
        {items
          .filter((e) => ids.includes(e.id))
          .map((e) => (
            <section key={e.id} className="border-t py-5">
              <span className="sub">
                {e.id} · {e.page ? "강의 p." + e.page : e.type}
              </span>
              <p className="my-3 whitespace-pre-line text-sm leading-6">
                {e.text}
              </p>
              {/^https?:\/\//.test(e.url) && (
                <a
                  href={e.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm text-accent"
                >
                  원문 열기 ↗
                </a>
              )}
            </section>
          ))}
      </dialog>
    </Sources.Provider>
  );
}
