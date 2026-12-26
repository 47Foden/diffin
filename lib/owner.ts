/** A random ID per browser: its sessions are stored under it (no sign-in). Client only. */
export function ownerId() {
  try {
    let id = localStorage.getItem("diffin-owner");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("diffin-owner", id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}
export const ownerHeaders = () => ({ "x-diffin-owner": ownerId() });
/** Tells the session list to reload (a session was made, renamed or deleted). */
export const sessionsChanged = () =>
  window.dispatchEvent(new Event("diffin-sessions"));
/** The card URL of a session's query. */
export function sessionHref(
  id: string,
  q: Record<string, string | boolean | undefined> = {},
) {
  const p = new URLSearchParams();
  if (q.concept) p.set("concept", String(q.concept));
  p.set("purpose", "flow");
  if (q.context) p.set("context", String(q.context));
  if (q.lectureId) p.set("lectureId", String(q.lectureId));
  if (q.demo) p.set("demo", "1");
  p.set("session", id);
  return "/card?" + p;
}
