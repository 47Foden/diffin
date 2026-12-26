import { mkdir, readFile, rename, writeFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { sql, migrate, usesDatabase } from "./db";

/**
 * Exploration sessions (one per search, with the card query to reopen it) and the chat
 * messages asked in them. Stored in PostgreSQL when DATABASE_URL is set (lib/db.ts);
 * otherwise in local JSON files (on Vercel that is /tmp, which does not survive a new
 * instance).
 */
/** The card query a session reopens (concept, direction, lecture). */
export type SessionQuery = Record<string, string | boolean | undefined>;
export type Session = {
  id: string;
  title: string;
  concept?: string;
  query?: SessionQuery;
  updatedAt: string;
};
export type Message = { role: "user" | "assistant"; content: string };

export const ownerId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export { usesDatabase };

async function db() {
  await migrate();
  return sql();
}

/* Local files: one JSON per owner. */
type Local = { sessions: (Session & { messages: Message[] })[] };
const dir = () =>
  process.env.DIFFIN_CHATS ||
  (process.env.VERCEL ? "/tmp/diffin-chats" : "data/chats");
const fileOf = (owner: string) => path.join(dir(), owner + ".json");
async function readLocal(owner: string): Promise<Local> {
  try {
    return JSON.parse(await readFile(fileOf(owner), "utf8"));
  } catch {
    return { sessions: [] };
  }
}
async function writeLocal(owner: string, data: Local) {
  await mkdir(dir(), { recursive: true });
  const tmp = fileOf(owner) + "." + randomUUID();
  await writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
  await rename(tmp, fileOf(owner));
}

type Row = {
  id: string;
  title: string;
  concept: string | null;
  query: SessionQuery | null;
  updated_at: Date;
};
const toSession = (r: Row): Session => ({
  id: r.id,
  title: r.title,
  ...(r.concept ? { concept: r.concept } : {}),
  ...(r.query ? { query: r.query } : {}),
  updatedAt: new Date(r.updated_at).toISOString(),
});

export async function listSessions(owner: string): Promise<Session[]> {
  if (usesDatabase()) {
    const q = await db();
    const rows = await q<Row[]>`
      select id, title, concept, query, updated_at from diffin_sessions
      where owner = ${owner} order by updated_at desc limit 100`;
    return rows.map(toSession);
  }
  const data = await readLocal(owner);
  return data.sessions
    .map(({ messages: _m, ...s }) => s)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getSession(
  owner: string,
  id: string,
): Promise<Session | null> {
  if (usesDatabase()) {
    const q = await db();
    const [row] = await q<Row[]>`
      select id, title, concept, query, updated_at from diffin_sessions
      where id = ${id} and owner = ${owner}`;
    return row ? toSession(row) : null;
  }
  return (await listSessions(owner)).find((s) => s.id === id) || null;
}

export async function getMessages(
  owner: string,
  id: string,
): Promise<Message[] | null> {
  if (usesDatabase()) {
    if (!(await getSession(owner, id))) return null;
    const q = await db();
    return q<Message[]>`
      select role, content from diffin_messages
      where session_id = ${id} order by id`;
  }
  const s = (await readLocal(owner)).sessions.find((x) => x.id === id);
  return s ? s.messages : null;
}

export async function createSession(
  owner: string,
  title: string,
  concept?: string,
  query?: SessionQuery,
): Promise<string> {
  const id = randomUUID();
  if (usesDatabase()) {
    const q = await db();
    await q`
      insert into diffin_sessions (id, owner, title, concept, query)
      values (${id}, ${owner}, ${title}, ${concept || null},
        ${query ? q.json(query as postgresJson) : null})`;
    return id;
  }
  const data = await readLocal(owner);
  data.sessions.push({
    id,
    title,
    ...(concept ? { concept } : {}),
    ...(query ? { query } : {}),
    updatedAt: new Date().toISOString(),
    messages: [],
  });
  await writeLocal(owner, data);
  return id;
}
type postgresJson = Parameters<ReturnType<typeof sql>["json"]>[0];

export async function addMessage(owner: string, id: string, message: Message) {
  if (usesDatabase()) {
    const q = await db();
    const [own] = await q`
      update diffin_sessions set updated_at = now()
      where id = ${id} and owner = ${owner} returning id`;
    if (!own) return;
    await q`
      insert into diffin_messages (session_id, role, content)
      values (${id}, ${message.role}, ${message.content})`;
    return;
  }
  const data = await readLocal(owner);
  const s = data.sessions.find((x) => x.id === id);
  if (!s) return;
  s.messages.push(message);
  s.updatedAt = new Date().toISOString();
  await writeLocal(owner, data);
}

export async function deleteSession(owner: string, id: string) {
  if (usesDatabase()) {
    const q = await db();
    const rows = await q`
      delete from diffin_sessions where id = ${id} and owner = ${owner}
      returning id`;
    return rows.length > 0;
  }
  const data = await readLocal(owner);
  const before = data.sessions.length;
  data.sessions = data.sessions.filter((x) => x.id !== id);
  if (!data.sessions.length) {
    await rm(fileOf(owner), { force: true });
    return before > 0;
  }
  await writeLocal(owner, data);
  return data.sessions.length < before;
}
