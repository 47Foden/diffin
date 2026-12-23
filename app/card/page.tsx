import CardView from "./view";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const q = await searchParams;
  return (
    <CardView
      key={JSON.stringify(q)}
      query={{
        demo: q.demo === "1",
        concept: q.concept || "",
        purpose: q.purpose === "latest" ? "latest" : "flow",
        learnedContext: q.context,
        lectureId: q.lectureId,
      }}
    />
  );
}
