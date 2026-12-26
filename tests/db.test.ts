import test from "node:test";
import assert from "node:assert/strict";

// Runs against a real PostgreSQL only when TEST_DATABASE_URL is set.
const url = process.env.TEST_DATABASE_URL;
test("sessions and messages in PostgreSQL", { skip: !url }, async () => {
  process.env.DATABASE_URL = url;
  const store = await import("@/lib/chatStore");
  const { shared } = await import("@/lib/sharedCache");
  assert.equal(store.usesDatabase(), true);
  const owner = "aaaaaaaa-2222-4333-8444-555555555555";
  const id = await store.createSession(
    owner,
    "Transformer · 비전",
    "Transformer",
    {
      concept: "Transformer",
      context: "비전",
    },
  );
  await store.addMessage(owner, id, { role: "user", content: "질문" });
  await store.addMessage(owner, id, { role: "assistant", content: "답" });
  const [s] = await store.listSessions(owner);
  assert.equal(s.id, id);
  assert.equal(s.query?.context, "비전");
  assert.deepEqual(
    (await store.getMessages(owner, id))!.map((m) => m.content),
    ["질문", "답"],
  );
  await store.saveCard(owner, id, { concept: "Transformer" });
  assert.deepEqual(await store.getCard(owner, id), { concept: "Transformer" });
  await store.ensureSession(owner, id, "again");
  assert.equal((await store.listSessions(owner)).length, 1);
  const other = "bbbbbbbb-2222-4333-8444-555555555555";
  assert.equal(await store.getMessages(other, id), null);
  assert.equal(await store.deleteSession(other, id), false);
  assert.equal(await store.deleteSession(owner, id), true);
  assert.equal(await store.getMessages(owner, id), null);
  delete process.env.DIFFIN_CACHE;
  await shared("search-unit", 0, { a: 1 });
  assert.deepEqual(await shared("search-unit", 1), { a: 1 });
  const { sql } = await import("@/lib/db");
  await sql().end();
});

test("database address under another name (custom prefix) is found", async () => {
  const { databaseSource } = await import("@/lib/db");
  const saved = { ...process.env };
  for (const k of Object.keys(process.env))
    if (/URL$/.test(k)) delete process.env[k];
  process.env.STORAGE_URL =
    ' "postgresql://u:p@ep-x.neon.tech/db?sslmode=require" ';
  process.env.STORAGE_URL_UNPOOLED = "postgresql://u:p@ep-y.neon.tech/db";
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.com";
  assert.deepEqual(databaseSource(), {
    name: "STORAGE_URL",
    url: "postgresql://u:p@ep-x.neon.tech/db?sslmode=require",
  });
  process.env = saved;
});
