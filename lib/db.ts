import postgres from "postgres";

/**
 * PostgreSQL through a plain connection string (DATABASE_URL, or POSTGRES_URL as Vercel's
 * Postgres integrations set it): any Postgres works, e.g. Neon, a local server, or a
 * hosted database's connection string. Tables are made on first use.
 */
let client: postgres.Sql | null = null;
let ready: Promise<void> | null = null;

/** The names hosting integrations give the connection string (Neon, Vercel, Prisma). */
const urlNames = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "NEON_DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
];
const strip = (v: string) =>
  v
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .trim();
const isPostgres = (v: string) => /^postgres(ql)?:\/\//i.test(strip(v));
/**
 * The connection string and the variable it came from. Known names first; otherwise any
 * variable holding a postgres:// URL (an integration connected with a custom prefix makes
 * e.g. STORAGE_URL).
 */
export function databaseSource(): { name: string; url: string } | null {
  for (const name of urlNames) {
    const v = process.env[name];
    if (v && isPostgres(v)) return { name, url: strip(v) };
  }
  const other = Object.entries(process.env).find(
    ([k, v]) =>
      /URL$/.test(k) && !/UNPOOLED|NON_POOLING/.test(k) && v && isPostgres(v),
  );
  return other ? { name: other[0], url: strip(other[1]!) } : null;
}
export const databaseUrl = () => databaseSource()?.url || "";
export const usesDatabase = () =>
  !!databaseUrl() && process.env.NODE_ENV !== "test";

export function sql(): postgres.Sql {
  const url = databaseUrl();
  if (!url) throw Error("DATABASE_URL is not set");
  if (!client) {
    const local = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
    client = postgres(url, {
      max: 3,
      idle_timeout: 20,
      connect_timeout: 10,
      // Pooled endpoints (Neon, PgBouncer) do not keep prepared statements.
      prepare: false,
      ...(url.includes("sslmode=") ? {} : { ssl: local ? false : "require" }),
    });
  }
  return client;
}

/** Creates the tables once per instance (safe to run again). */
export function migrate() {
  ready ||= (async () => {
    const db = sql();
    await db`create table if not exists diffin_sessions (
      id uuid primary key,
      owner text not null,
      title text not null,
      concept text,
      query jsonb,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`;
    // The finished card of the session, so reopening it does not search again.
    await db`alter table diffin_sessions add column if not exists card jsonb`;
    await db`create index if not exists diffin_sessions_owner on diffin_sessions (owner, updated_at desc)`;
    await db`create table if not exists diffin_messages (
      id bigserial primary key,
      session_id uuid not null references diffin_sessions (id) on delete cascade,
      role text not null check (role in ('user', 'assistant')),
      content text not null,
      created_at timestamptz not null default now()
    )`;
    await db`create index if not exists diffin_messages_session on diffin_messages (session_id, id)`;
    await db`create table if not exists diffin_research_cache (
      cache_key text primary key,
      payload jsonb not null,
      updated_at timestamptz not null default now()
    )`;
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}
