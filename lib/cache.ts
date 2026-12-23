import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
export const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
function file(key: string) {
  const dir =
    process.env.DIFFIN_CACHE ||
    (process.env.VERCEL ? "/tmp/diffin" : "data/cache");
  return path.join(
    dir,
    (/^[\p{L}\p{N} _-]{1,70}$/u.test(key) ? key : hash(key)) + ".json",
  );
}
export async function get<T>(key: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file(key), "utf8"));
  } catch {
    return null;
  }
}
export async function set(key: string, value: unknown) {
  const dest = file(key),
    tmp = dest + "." + randomUUID();
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(tmp, JSON.stringify(value), { mode: 0o600 });
  await rename(tmp, dest);
}
export async function optional<T>(
  key: string,
  load: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    const k = "aux2-" + hash(key),
      hit = await get<{ value: T }>(k);
    if (hit !== null && "value" in hit) return hit.value;
    const value = await load();
    await set(k, { value });
    return value;
  } catch (e) {
    console.warn(key.split(":")[0], String(e));
    return fallback;
  }
}
