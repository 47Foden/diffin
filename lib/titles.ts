import { normalize } from "./openreview";

/** Same paper title, allowing small differences (punctuation, a dropped subtitle word). */
export function sameTitle(a: string, b: string) {
  const x = normalize(a),
    y = normalize(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const w = (t: string) => new Set(t.toLowerCase().match(/[a-z0-9]+/g) || []);
  const A = w(a),
    B = w(b);
  const common = [...A].filter((t) => B.has(t)).length;
  return common / Math.max(A.size, B.size) >= 0.85;
}
