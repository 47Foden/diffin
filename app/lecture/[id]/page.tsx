"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Purpose, Concept } from "@/types";
import PurposeToggle from "@/components/PurposeToggle";
import { ChevronRight, Flame } from "lucide-react";
export default function Lecture() {
  const { id } = useParams<{ id: string }>();
  const [list, set] = useState<Concept[]>([]),
    [status, notify] = useState("개념을 불러오는 중…"),
    [filter, search] = useState(""),
    [purpose, choose] = useState<Purpose>("flow");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/lecture/" + id + "/concepts", { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        set(data.concepts);
        notify(data.concepts.length ? "" : "추출된 개념이 없습니다.");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          notify("강의를 찾을 수 없습니다. PDF를 다시 올려 주세요.");
      });
    return () => controller.abort();
  }, [id]);
  const groups = new Map<number, Concept[]>();
  for (const c of list) {
    if (
      !(c.concept + " " + c.englishTerm)
        .toLowerCase()
        .includes(filter.trim().toLowerCase())
    )
      continue;
    const start = Math.floor((c.pages[0] - 1) / 10) * 10 + 1;
    if (!groups.has(start)) groups.set(start, []);
    groups.get(start)!.push(c);
  }
  return (
    <>
      <h1 className="heading">
        강의에서 찾은 개념 <span className="text-accent">{list.length}</span>
      </h1>
      <div className="my-6 flex flex-col items-start gap-3 sm:flex-row">
        <input
          type="search"
          placeholder="개념 이름 검색"
          aria-label="개념 이름 검색"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <PurposeToggle value={purpose} onChange={choose} />
      </div>
      <p role="status">
        {status || (!groups.size ? "검색 결과가 없습니다." : "")}
      </p>
      {[...groups].map(([start, items], index) => (
        <details
          key={start}
          open={index === 0 || !!filter}
          className="panel mb-4"
        >
          <summary className="font-semibold">
            {start}–{start + 9}쪽 · {items.length}개
          </summary>
          {items.map((c) => (
            <Link
              key={c.englishTerm}
              className="mt-4 flex items-center gap-3 border-t pt-4 hover:text-accent"
              href={
                "/card?" +
                new URLSearchParams({
                  concept: c.englishTerm,
                  lectureId: id,
                  purpose,
                })
              }
            >
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {c.pages.map((n) => (
                    <span
                      className="rounded bg-accent/5 px-2 text-sm text-accent"
                      key={n}
                    >
                      p.{n}
                    </span>
                  ))}
                  <strong>{c.concept}</strong>
                  <span className="sub">{c.englishTerm}</span>
                  {c.activity === "high" && (
                    <span className="flex items-center text-sm text-accent">
                      <Flame size={15} />
                      후속 연구 활발
                    </span>
                  )}
                  {c.activity === "normal" && <span className="sub">보통</span>}
                </div>
                <p className="mt-2 text-sm">{c.summary}</p>
              </div>
              <ChevronRight size={18} />
            </Link>
          ))}
        </details>
      ))}
    </>
  );
}
