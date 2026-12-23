"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  BookOpen,
  ArrowRight,
  ArrowUpRight,
  FileUp,
  LoaderCircle,
} from "lucide-react";
import type { Purpose } from "@/types";
import { demos } from "@/lib/demos";
import PurposeToggle from "@/components/PurposeToggle";
function Sketch() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 272 128"
      className="hidden w-60 text-accent md:block"
    >
      <defs>
        <pattern id="grid" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1" fill="currentColor" opacity=".18" />
        </pattern>
      </defs>
      <rect width="272" height="128" fill="url(#grid)" />
      <path
        d="M12 98 H60 Q78 98 78 80 V68 Q78 52 96 52 H148 Q168 52 168 35 Q168 21 185 21 H254"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M111 52 Q135 52 135 80 Q135 106 166 106 H223"
        strokeDasharray="4 4"
        fill="none"
        stroke="currentColor"
      />
      {[
        [32, 98],
        [110, 52],
        [224, 106],
        [230, 21],
      ].map(([x, y], i) => (
        <g key={x} transform={"translate(" + x + " " + y + ")"}>
          <circle r="13" fill="currentColor" opacity=".10" />
          <circle
            r="6"
            className={i === 3 ? "fill-accent" : "fill-paper"}
            stroke="currentColor"
            strokeWidth="2"
          />
        </g>
      ))}
    </svg>
  );
}
export default function Home() {
  const [pdf, mode] = useState(false),
    [concept, name] = useState(""),
    [context, learn] = useState(""),
    [purpose, choose] = useState<Purpose>("flow"),
    [busy, wait] = useState(""),
    [error, fail] = useState(""),
    [drag, hover] = useState(false);
  const router = useRouter();
  function start(term: string, demo = false) {
    if (!term.trim()) return;
    const params = new URLSearchParams({ concept: term.trim(), purpose });
    if (!demo && context.trim()) params.set("context", context.trim());
    if (demo) params.set("demo", "1");
    router.push("/card?" + params);
  }
  async function upload(file?: File) {
    if (!file || busy) return;
    if (!/\.pdf$/i.test(file.name) || file.size > 20 * 1024 * 1024)
      return fail("20MB 이하 PDF를 선택하세요.");
    fail("");
    wait(file.name);
    try {
      const body = new FormData();
      body.set("file", file);
      const r = await fetch("/api/lecture", { method: "POST", body });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw Error(data?.error || "PDF 업로드에 실패했습니다.");
      router.push("/lecture/" + data.lectureId);
    } catch (e) {
      wait("");
      fail(String(e).replace("Error: ", ""));
    }
  }
  return (
    <div className="mx-auto max-w-[800px]">
      <div className="mb-9 flex items-center justify-between sm:mt-6">
        <h1 className="text-[30px] font-bold leading-tight tracking-[-0.04em] sm:text-[42px]">
          강의에서 배운 개념,
          <br />
          지금은 <span className="text-accent">어떻게 바뀌었을까?</span>
        </h1>
        <Sketch />
      </div>
      <section className="overflow-hidden rounded-panel border bg-paper shadow-panel">
        <div className="flex border-b">
          {[Search, BookOpen].map((Icon, i) => (
            <button
              key={i}
              disabled={!!busy}
              onClick={() => mode(!!i)}
              aria-pressed={pdf === !!i}
              className={
                "flex flex-1 items-center justify-center gap-2 border-b-2 py-5 text-sm font-semibold sm:text-base " +
                (pdf === !!i
                  ? "border-accent text-accent"
                  : "border-transparent text-muted hover:bg-canvas")
              }
            >
              <Icon size={18} />
              {i ? "강의자료로 찾기" : "키워드로 찾기"}
            </button>
          ))}
        </div>
        {pdf ? (
          <div className="p-6">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                hover(true);
              }}
              onDragLeave={() => hover(false)}
              onDrop={(e) => {
                e.preventDefault();
                hover(false);
                upload(e.dataTransfer.files[0]);
              }}
              className={
                "flex cursor-pointer flex-col items-center gap-3 rounded-panel border border-dashed px-4 py-16 text-center hover:border-accent focus-within:border-accent " +
                (drag ? "border-accent bg-accent/5" : "bg-canvas")
              }
            >
              <input
                type="file"
                accept=".pdf"
                className="sr-only"
                disabled={!!busy}
                onChange={(e) => {
                  upload(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {busy ? (
                <>
                  <LoaderCircle className="animate-spin text-accent" />
                  <span role="status">{busy} · 업로드 및 개념 분석 중</span>
                </>
              ) : (
                <>
                  <FileUp className="text-accent" size={28} />
                  <strong>강의자료를 끌어 놓거나 눌러서 선택하세요</strong>
                  <span className="sub">텍스트 포함 PDF · 최대 20MB</span>
                </>
              )}
            </label>
            <p role="alert">{error}</p>
          </div>
        ) : (
          <form
            className="space-y-5 p-6 sm:p-8"
            onSubmit={(e) => {
              e.preventDefault();
              start(concept);
            }}
          >
            <label className="block text-sm font-semibold">
              개념
              <input
                className="mt-2 text-base font-normal"
                required
                maxLength={180}
                value={concept}
                onChange={(e) => name(e.target.value)}
                placeholder="예: BatchNorm"
              />
            </label>
            <label className="block text-sm font-semibold">
              배운 맥락 <span className="sub font-normal">(선택)</span>
              <input
                className="mt-2 text-base font-normal"
                value={context}
                maxLength={500}
                onChange={(e) => learn(e.target.value)}
                placeholder="예: CNN 수업에서 배움"
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <PurposeToggle value={purpose} onChange={choose} />
              <button
                className="primary w-full sm:w-40"
                disabled={!concept.trim()}
              >
                탐색하기 <ArrowRight size={18} />
              </button>
            </div>
          </form>
        )}
      </section>
      <section id="demo" className="mt-7 flex flex-wrap items-center gap-2">
        <h2 className="sub mr-2 w-full font-semibold sm:w-auto">데모 개념</h2>
        {demos.map((x) => (
          <button
            key={x}
            onClick={() => start(x, true)}
            className="chip flex items-center gap-1"
          >
            {x}
            <ArrowUpRight size={14} className="text-muted" />
          </button>
        ))}
      </section>
    </div>
  );
}
