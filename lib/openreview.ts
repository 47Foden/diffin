import { request } from "./http";
import { optional } from "./cache";
export const normalize = (s: string) =>
  s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
type Note = {
  id: string;
  forum: string;
  invitations?: string[];
  invitation?: string;
  content: Record<string, { value: string }>;
};
export type Review = { url: string; weaknesses: string };
async function notes(path: string): Promise<Note[]> {
  return (
    (await (await request("https://api2.openreview.net/notes" + path)).json())
      .notes || []
  );
}
export function getReviews(title: string) {
  return optional<Review[] | null>(
    "reviews:" + title,
    async () => {
      const match = (
        await notes("/search?source=papers&term=" + encodeURIComponent(title))
      ).find(
        (n) =>
          n.id === n.forum &&
          normalize(n.content.title?.value || "") === normalize(title),
      );
      if (!match) return null;
      const forum = encodeURIComponent(match.forum);
      return (await notes("?forum=" + forum))
        .filter((n) =>
          [...(n.invitations || []), n.invitation || ""].some((x) =>
            x.includes("Official_Review"),
          ),
        )
        .map((n) => ({
          url:
            "https://openreview.net/forum?id=" +
            forum +
            "&noteId=" +
            encodeURIComponent(n.id),
          weaknesses: n.content.weaknesses?.value || "",
        }));
    },
    null,
  );
}
