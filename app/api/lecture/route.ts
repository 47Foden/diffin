import { parseLecture } from "@/lib/lecture";
export async function POST(req: Request) {
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || file.size > 20 * 1024 * 1024)
    return Response.json(
      { error: "20MB 이하 PDF를 선택하세요" },
      { status: 400 },
    );
  try {
    const { lectureId, concepts } = await parseLecture(
      new Uint8Array(await file.arrayBuffer()),
    );
    return Response.json({ lectureId, concepts });
  } catch (e) {
    const llm = e instanceof Error && e.message === "LLM";
    return Response.json(
      {
        error: llm
          ? "개념 추출에 실패했습니다. LLM 설정을 확인하세요."
          : "텍스트가 포함된 PDF만 지원합니다",
      },
      { status: llm ? 502 : 422 },
    );
  }
}
