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

/*
 * This browser's copy of its sessions, cards and chats. The server (PostgreSQL) is the
 * record; without a database its files vanish with the instance, and this copy still lets
 * the same browser reopen a session without searching again.
 */
export type LocalSession = {
  id: string;
  title: string;
  concept?: string;
  query?: Record<string, string | boolean | undefined>;
  updatedAt: string;
};
const read = <T>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
export const localSessions = () => read<LocalSession[]>("diffin-sessions", []);
export function rememberSession(s: LocalSession) {
  write(
    "diffin-sessions",
    [s, ...localSessions().filter((x) => x.id !== s.id)].slice(0, 100),
  );
}
export function touchSession(id: string) {
  const all = localSessions();
  const s = all.find((x) => x.id === id);
  if (s) rememberSession({ ...s, updatedAt: new Date().toISOString() });
}
export function forgetSession(id: string) {
  write(
    "diffin-sessions",
    localSessions().filter((x) => x.id !== id),
  );
  try {
    localStorage.removeItem("diffin-card-" + id);
    localStorage.removeItem("diffin-chat-" + id);
  } catch {}
}
export const localCard = <T>(id: string) =>
  read<T | null>("diffin-card-" + id, null);
/** Keeps a session's card; when storage is full, the oldest sessions' cards go first. */
export function rememberCard(id: string, card: unknown) {
  if (write("diffin-card-" + id, card)) return;
  for (const old of localSessions().reverse()) {
    if (old.id === id) continue;
    try {
      localStorage.removeItem("diffin-card-" + old.id);
    } catch {}
    if (write("diffin-card-" + id, card)) return;
  }
}
export type LocalTurn = { role: "user" | "assistant"; content: string };
export const localChat = (id: string) =>
  read<LocalTurn[]>("diffin-chat-" + id, []);
export const rememberChat = (id: string, turns: LocalTurn[]) =>
  write("diffin-chat-" + id, turns.slice(-40));
