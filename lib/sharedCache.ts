import { sql, migrate, usesDatabase } from "./db";

// Opt-in server-only Postgres storage for public research data (DATABASE_URL).
// Never lecture files or personalized cards.
const publicKey = /^(aux2|body|origin|search|citations|relation-v2)-/;
export async function shared<T>(
  key: string,
  days: number,
  value?: unknown,
): Promise<T | null> {
  if (!usesDatabase() || !publicKey.test(key) || process.env.DIFFIN_CACHE)
    return null;
  try {
    await migrate();
    const q = sql();
    if (value !== undefined) {
      await q`
        insert into diffin_research_cache (cache_key, payload, updated_at)
        values (${key}, ${q.json(value as Parameters<typeof q.json>[0])}, now())
        on conflict (cache_key) do update
        set payload = excluded.payload, updated_at = now()`;
      return null;
    }
    const since = Number.isFinite(days)
      ? new Date(Date.now() - days * 86400000)
      : new Date(0);
    const [row] = await q<{ payload: T }[]>`
      select payload from diffin_research_cache
      where cache_key = ${key} and updated_at >= ${since}`;
    return row?.payload ?? null;
  } catch (e) {
    console.warn("shared research cache", String(e));
    return null;
  }
}
