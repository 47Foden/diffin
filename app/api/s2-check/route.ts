/**
 * Checks the Semantic Scholar key and the LLM key with one request each, without exposing
 * them. Open /api/s2-check after a deploy: ok:true means both work.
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
    const [llm, jev] = await Promise.all([checkLLM(), checkJev()]);
    return Response.json({
      ok: res.ok && llm.ok,
      jev,
      s2: {
        hasKey: !!key,
        keyLength: key.length,
        status: res.status,
        ok: res.ok,
        hint,
      },
      llm,
      ms: Date.now() - started,
    });
  } catch (e) {
    return Response.json(
      { hasKey: !!key, ok: false, error: String(e), ms: Date.now() - started },
      { status: 502 },
    );
  }
}

/** Lists models with the LLM key: 401 means a wrong key, 429 a used-up quota. */
async function checkLLM() {
  const key = process.env.LLM_API_KEY?.trim() || "";
  if (!key) return { hasKey: false, ok: false, hint: "LLM_API_KEY가 없어요." };
  try {
    const res = await fetch("https://api.openai.com/v1/models", {
      headers: { Authorization: "Bearer " + key },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    return {
      hasKey: true,
      ok: res.ok,
      status: res.status,
      model: process.env.LLM_MODEL || "gpt-4.1-mini",
      hint: res.ok
        ? "정상"
        : res.status === 401
          ? "LLM 키가 거부됐어요. 키 값을 확인하세요."
          : res.status === 429
            ? "LLM 사용 한도나 크레딧이 소진됐을 수 있어요."
            : "LLM 응답 오류",
    };
  } catch (e) {
    return { hasKey: true, ok: false, hint: String(e) };
  }
}

/** Lists TypeSafe models with the key (no text is sent to the model). JEV is optional. */
async function checkJev() {
  const key = process.env.TYPESAFE_API_KEY?.trim() || "";
  if (!key)
    return {
      hasKey: false,
      ok: false,
      hint: "TYPESAFE_API_KEY가 없어 JEV 판정을 건너뜁니다.",
    };
  try {
    const base = (
      process.env.TYPESAFE_API_BASE || "https://api.typesafe.ai"
    ).replace(/\/$/, "");
    const res = await fetch(base + "/v1/models", {
      headers: { Authorization: "Bearer " + key },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    return {
      hasKey: true,
      ok: res.ok,
      status: res.status,
      model: process.env.JEV_MODEL || "jev-latest",
      hint: res.ok
        ? "정상"
        : res.status === 401
          ? "TypeSafe 키가 거부됐어요. 키 값을 확인하세요."
          : res.status === 429
            ? "TypeSafe 요청 한도를 넘었어요."
            : "TypeSafe 응답 오류",
    };
  } catch (e) {
    return { hasKey: true, ok: false, hint: String(e) };
  }
}
