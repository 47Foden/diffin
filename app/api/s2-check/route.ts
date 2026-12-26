import { databaseSource, migrate, sql } from "@/lib/db";
import { llmConfig, completion, LLMError, llmReason } from "@/lib/llm";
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
    const [llm, jev, database] = await Promise.all([
      checkLLM(),
      checkJev(),
      checkDatabase(),
    ]);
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
      database,
      ms: Date.now() - started,
    });
  } catch (e) {
    return Response.json(
      { hasKey: !!key, ok: false, error: String(e), ms: Date.now() - started },
      { status: 502 },
    );
  }
}

/** Which variable holds the database address, and whether the database answers. */
async function checkDatabase() {
  const src = databaseSource();
  if (!src)
    return {
      configured: false,
      ok: false,
      hint: "postgres:// 주소를 가진 환경변수가 없어요. Storage에서 DB를 이 프로젝트에 연결하고 다시 배포하세요.",
    };
  try {
    await migrate();
    await sql()`select 1`;
    return { configured: true, variable: src.name, ok: true, hint: "정상" };
  } catch (e) {
    return {
      configured: true,
      variable: src.name,
      ok: false,
      hint:
        "연결 실패: " +
        String(e instanceof Error ? e.message : e).slice(0, 200),
    };
  }
}

/** Sends one tiny request with the configured key, base URL and model. */
async function checkLLM() {
  const { key, base, model } = llmConfig();
  if (!key) return { hasKey: false, ok: false, hint: "LLM_API_KEY가 없어요." };
  try {
    await completion(
      { messages: [{ role: "user", content: "Reply with: ok" }] },
      20000,
    );
    return { hasKey: true, ok: true, base, model, hint: "정상" };
  } catch (e) {
    return {
      hasKey: true,
      ok: false,
      base,
      model,
      ...(e instanceof LLMError ? { status: e.status } : {}),
      hint: llmReason(e),
    };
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
