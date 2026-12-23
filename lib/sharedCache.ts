// Opt-in server-only PostgREST storage. Never send lecture files or personalized cards.
const publicKey = /^(aux2|body|origin|search|citations|relation-v2)-/;
export async function shared<T>(
  key: string,
  days: number,
  value?: unknown,
): Promise<T | null> {
  const base = process.env.SUPABASE_URL,
    token = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (
    !base ||
    !token ||
    !publicKey.test(key) ||
    process.env.NODE_ENV === "test" ||
    process.env.DIFFIN_CACHE
  )
    return null;
  const writing = value !== undefined;
  try {
    const url = new URL("/rest/v1/diffin_research_cache", base);
    if (url.protocol !== "https:") return null;
    if (!writing) {
      url.searchParams.set("cache_key", "eq." + key);
      url.searchParams.set("select", "payload");
      if (Number.isFinite(days))
        url.searchParams.set(
          "updated_at",
          "gte." + new Date(Date.now() - days * 86400000).toISOString(),
        );
    }
    const r = await fetch(url, {
      method: writing ? "POST" : "GET",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2500),
      headers: {
        apikey: token,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: writing
        ? JSON.stringify({
            cache_key: key,
            payload: value,
            updated_at: new Date().toISOString(),
          })
        : undefined,
    });
    if (!r.ok) throw Error(String(r.status));
    return writing ? null : ((await r.json())[0]?.payload ?? null);
  } catch (e) {
    console.warn("shared research cache", String(e));
    return null;
  }
}
