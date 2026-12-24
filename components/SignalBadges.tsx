"use client";
import { useRef, useState } from "react";
import type { Signals } from "@/types";
const labels = {
  relation: [
    "관계",
    "후속 연구가 이 방법을 바꾸거나 넓혔다는 인용 근거가 있음",
  ],
  verified: ["검증", "학회·저널에 실렸거나 전문가 리뷰가 있음"],
  adopted: ["채택", "실제 모델이나 라이브러리에서 사용된 기록이 있음"],
  suitable: ["적합성", "학부 강의 수준에서 읽을 수 있는 자료가 있음"],
};
export default function SignalBadges({ signals }: { signals: Signals }) {
  const [active, set] = useState<keyof Signals>();
  return (
    <div onMouseLeave={() => set(undefined)}>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(labels) as (keyof Signals)[]).map((k) => (
          <button
            key={k}
            aria-expanded={active === k}
            onMouseEnter={() => set(k)}
            onFocus={() => set(k)}
            onBlur={() => set(undefined)}
            onClick={() => set(k)}
            className={
              "rounded-full px-2 py-1 text-xs font-semibold " +
              (signals[k] ? "bg-accent text-paper" : "bg-line/50 text-muted")
            }
          >
            {signals[k] ? "✓ " : ""}
            {labels[k][0]}
          </button>
        ))}
      </div>
      {active && (
        <p className="sub mt-2 rounded-panel bg-canvas p-3" role="tooltip">
          {labels[active][1]}
          {!signals[active] && " · 이 논문에서는 미확인"}
        </p>
      )}
    </div>
  );
}
export function SelectionGuide({
  curated,
  provider,
}: {
  curated?: boolean;
  provider?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <footer className="sub mt-5 flex flex-wrap justify-between gap-3">
      <button
        className="hover:text-accent"
        onClick={() => ref.current?.showModal()}
      >
        이 자료는 어떻게 골랐나요?
      </button>
      <span>
        {curated
          ? "데모 출처 · arXiv"
          : provider === "arxiv" || provider === "open"
            ? "공개 논문 검색 · arXiv"
            : "Data from Semantic Scholar"}
      </span>
      <dialog
        ref={ref}
        className="panel m-auto max-w-[min(440px,90vw)] space-y-4 leading-6 text-ink backdrop:bg-ink/20"
      >
        <h2 className="text-lg font-bold">연구 선정 기준</h2>
        {curated && (
          <p>
            이 데모는 초록에서 드러나는 변화에 따라 직접 배치했습니다. 아래는
            실시간 검색의 선정 기준입니다.
          </p>
        )}
        <p>
          원조 논문에서 출발해, 그 방법을 대체하거나 확장했다는 인용 근거가 있는
          후속 연구를 살펴봅니다.
        </p>
        <p>
          출발 연도부터 올해까지를 구간으로 나누고(중간 단계는 최근 9년, 최신
          동향은 5년 이내), 구간마다 앞 단계를 인용한 연구를 우선해 한 편씩
          고릅니다. 마지막 구간은 최근 2년(최전선)입니다. 점수는 SPECTER2 임베딩
          기준 출발 논문과의 유사도에서 이미 고른 논문과의 중복을 뺀 값(MMR)에
          인용 관계, 연간 인용 수, 서베이·LLM 제안 여부를 더해 계산합니다.
        </p>
        <p>
          원조 1편에 전환점·표준·최전선을 채우며, 흐름 이해는 전환점을, 최신
          동향은 최전선을 더 많이 담습니다. 3편을 채우지 못하면 근거가 약한
          연구도 넣고 ‘근거 약함’을 표시합니다.
        </p>
        <button className="primary" onClick={() => ref.current?.close()}>
          닫기
        </button>
      </dialog>
    </footer>
  );
}
