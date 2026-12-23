export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export class Upstream extends Error {
  constructor(public status: number) {
    super("HTTP " + status);
  }
}
export async function request(
  url: string,
  init: RequestInit = {},
  retries = 0,
): Promise<Response> {
  for (let i = 0; ; i++) {
    const start = Date.now();
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      ...init,
    });
    console.info(url.split("?")[0], res.status, Date.now() - start, "ms");
    if (res.ok) return res;
    if (res.status !== 429 || i >= retries) throw new Upstream(res.status);
    const wait = res.headers.get("retry-after");
    await sleep(
      !wait
        ? 1000 * 2 ** i
        : isNaN(+wait)
          ? Math.max(0, Date.parse(wait) - Date.now())
          : +wait * 1000,
    );
  }
}
