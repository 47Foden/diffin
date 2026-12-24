/**
 * Checks the Semantic Scholar key with one request, without exposing it.
 * Open /api/s2-check after a deploy: ok:true means S2 search works with the key.
 */
export async function GET(req: Request) {
  // Reading the request keeps this handler dynamic (never prerendered at build time).
  void new URL(req.url);
  const key = process.env.S2_API_KEY?.trim() || "";
  const started = Date.now();
  try {
    const res = await fetch(
      "https://api.semanticscholar.org/graph/v1/paper/search?query=batch+normalization&limit=1&fields=title",
      {
        headers: key ? { "x-api-key": key } : {},
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      },
    );
    const hint =
      res.status === 403
        ? "키가 거부됐어요. 키 값(앞뒤 공백 포함)과 승인 여부를 확인하세요."
        : res.status === 429
          ? "요청 한도(초당 1건)를 넘었어요. 잠시 후 다시 확인하세요."
          : res.ok
            ? "정상"
            : "Semantic Scholar 응답 오류";
    return Response.json({
      hasKey: !!key,
      keyLength: key.length,
      status: res.status,
      ok: res.ok,
      hint,
      ms: Date.now() - started,
    });
  } catch (e) {
    return Response.json(
      { hasKey: !!key, ok: false, error: String(e), ms: Date.now() - started },
      { status: 502 },
    );
  }
}
