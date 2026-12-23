import type { Purpose } from "@/types";
export default function PurposeToggle({
  value,
  onChange,
}: {
  value: Purpose;
  onChange: (p: Purpose) => void;
}) {
  return (
    <div
      className="inline-flex shrink-0 rounded-panel bg-canvas p-1 border"
      aria-label="탐색 목적"
    >
      {(["flow", "latest"] as const).map((x) => (
        <button
          type="button"
          key={x}
          aria-pressed={x === value}
          onClick={() => onChange(x)}
          className={
            "rounded-lg px-4 py-2 text-sm font-semibold " +
            (value === x
              ? "bg-paper text-accent shadow-panel ring-1 ring-line"
              : "text-muted")
          }
        >
          {x === "flow" ? "흐름 이해" : "최신 동향"}
        </button>
      ))}
    </div>
  );
}
