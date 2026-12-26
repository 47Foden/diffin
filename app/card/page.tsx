import CardView from "./view";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const q = await searchParams;
  // The session ID only names where the chat is stored: it does not change the card.
  const { session, ...card } = q;
  return (
    <CardView
      key={JSON.stringify(card)}
      session={session}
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
