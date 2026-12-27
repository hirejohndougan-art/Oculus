// Emails kept for the next cron run (S-1412). Every message is invented.
import { afterAll, beforeAll, expect, it } from "vitest";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { testKeyring } from "./second-factor.fixtures.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";
import { keepUnsentMail, MAX_UNSENT_MAIL, takeUnsentMail } from "./unsent-mail.js";

let testDb: TestDatabase;
let db: Database;
const keys = testKeyring();
const HOUR = 3_600_000;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 4 });
}, 120_000);
afterAll(async () => {
  await db.close();
  await testDb.drop();
});

const mail = (message: string, nextIn = -1000, lasts = HOUR) => ({
  message,
  attempts: 1,
  nextAt: Date.now() + nextIn,
  notAfter: Date.now() + lasts,
});
const left = async () => (await db.rows(sql`SELECT id FROM public.unsent_mail`)).length;

it("gives back what is due, once, and leaves what isn't", async () => {
  expect(await keepUnsentMail(db, keys, mail("due"))).toBe(true);
  expect(await keepUnsentMail(db, keys, mail("not yet", HOUR / 2))).toBe(true);
  expect(await keepUnsentMail(db, keys, mail("too late", -1000, -1))).toBe(true);
  const both = await Promise.all([takeUnsentMail(db, keys), takeUnsentMail(db, keys)]);
  expect(both.flat().map((m) => [m.message, m.attempts])).toEqual([["due", 1]]);
  expect(await left()).toBe(1);
  await db.execute(sql`DELETE FROM public.unsent_mail`);
});

it("drops one moved to another row", async () => {
  await keepUnsentMail(db, keys, mail("moved"));
  await db.execute(sql`UPDATE public.unsent_mail SET id = gen_random_uuid()`);
  expect(await takeUnsentMail(db, keys)).toEqual([]);
  expect(await left()).toBe(0);
});

it("keeps no more than its limit", async () => {
  await db.execute(sql`
    INSERT INTO public.unsent_mail (id, sealed, attempts, next_at, not_after)
    SELECT gen_random_uuid(), decode(repeat('00', 40), 'hex'), 1, now() + interval '1 hour',
           now() + interval '1 day'
    FROM generate_series(1, ${MAX_UNSENT_MAIL})`);
  expect(await keepUnsentMail(db, keys, mail("one more"))).toBe(false);
});
