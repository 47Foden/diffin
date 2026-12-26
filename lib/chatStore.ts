import { mkdir, readFile, rename, writeFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

/**
 * Chat sessions and messages. Stored in Supabase (tables from scripts/chat.sql) when
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set; otherwise in local JSON files
 * (on Vercel that is /tmp, which does not survive a new instance).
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
export const usesDatabase = () =>
  !!process.env.SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

async function rest<T>(
  table: string,
  query: Record<string, string>,
  init: { method?: string; body?: unknown; prefer?: string } = {},
): Promise<T> {
  const url = new URL("/rest/v1/" + table, process.env.SUPABASE_URL);
  if (url.protocol !== "https:") throw Error("SUPABASE_URL must be https");
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const token = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const r = await fetch(url, {
    method: init.method || "GET",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      apikey: token,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Prefer: init.prefer || "return=representation",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!r.ok) throw Error("chat database " + r.status + " " + (await r.text()));
  const text = await r.text();
  return (text ? JSON.parse(text) : null) as T;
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

export async function listSessions(owner: string): Promise<Session[]> {
  if (usesDatabase()) {
    const rows = await rest<
      {
        id: string;
        title: string;
        concept: string | null;
        query: SessionQuery | null;
        updated_at: string;
      }[]
    >("diffin_chat_sessions", {
      owner: "eq." + owner,
      select: "id,title,concept,query,updated_at",
      order: "updated_at.desc",
      limit: "100",
    });
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      ...(r.concept ? { concept: r.concept } : {}),
      ...(r.query ? { query: r.query } : {}),
      updatedAt: r.updated_at,
    }));
  }
  const data = await readLocal(owner);
  return data.sessions
    .map(({ messages: _m, ...s }) => s)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getMessages(
  owner: string,
  id: string,
): Promise<Message[] | null> {
  if (usesDatabase()) {
    const own = await rest<{ id: string }[]>("diffin_chat_sessions", {
      id: "eq." + id,
      owner: "eq." + owner,
      select: "id",
    });
    if (!own.length) return null;
    return rest<Message[]>("diffin_chat_messages", {
      session_id: "eq." + id,
      select: "role,content",
      order: "id.asc",
    });
  }
  const s = (await readLocal(owner)).sessions.find((x) => x.id === id);
  return s ? s.messages : null;
}

export async function getSession(
  owner: string,
  id: string,
): Promise<Session | null> {
  return (await listSessions(owner)).find((s) => s.id === id) || null;
}

export async function createSession(
  owner: string,
  title: string,
  concept?: string,
  query?: SessionQuery,
): Promise<string> {
  if (usesDatabase()) {
    const [row] = await rest<{ id: string }[]>(
      "diffin_chat_sessions",
      { select: "id" },
      {
        method: "POST",
        body: {
          owner,
          title,
          concept: concept || null,
          query: query || null,
        },
      },
    );
    return row.id;
  }
  const data = await readLocal(owner);
  const id = randomUUID();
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

export async function addMessage(owner: string, id: string, message: Message) {
  if (usesDatabase()) {
    await rest(
      "diffin_chat_messages",
      {},
      {
        method: "POST",
        body: { session_id: id, ...message },
        prefer: "return=minimal",
      },
    );
    await rest(
      "diffin_chat_sessions",
      { id: "eq." + id, owner: "eq." + owner },
      {
        method: "PATCH",
        body: { updated_at: new Date().toISOString() },
        prefer: "return=minimal",
      },
    );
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
    const rows = await rest<{ id: string }[]>(
      "diffin_chat_sessions",
      { id: "eq." + id, owner: "eq." + owner, select: "id" },
      { method: "DELETE" },
    );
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
