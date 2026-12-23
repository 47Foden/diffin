import type { Card, Role } from "@/types";
import { Cite } from "./Evidence";
const colors: Record<Role, string> = {
  원조: "bg-origin",
  전환점: "bg-turn",
  표준: "bg-standard",
  최전선: "bg-frontier",
};
export function Badge({ role }: { role: Role }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-semibold">
      <i className={"size-2 rounded-full " + colors[role]} />
      {role}
    </span>
  );
}
const labels = {
  background: "연구 배경",
  setup: "실험 조건",
  baseline: "비교 대상",
  results: "정량 근거",
  limitations: "한계와 과제",
};
export function Summary({ row }: { row: Card["layer4"][number] }) {
  return (
    <table className="mt-3 w-full table-fixed text-left text-sm leading-6">
      <tbody>
        {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
          <tr key={k} className="border-t">
            <th className="w-24 bg-canvas px-3 py-3 align-top font-medium">
              {labels[k]}
            </th>
            <td className="p-3">
              {row.summary[k]}
              {k === "limitations" && row.limitationSource && (
                <span className="sub">
                  {" "}
                  ·{" "}
                  {row.limitationSource === "review"
                    ? "리뷰어 지적"
                    : "저자 자기 보고"}
                </span>
              )}
              <Cite ids={row.evidenceIds} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
